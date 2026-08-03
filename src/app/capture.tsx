import * as Haptics from 'expo-haptics';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ai } from '@/ai';
import {
  abortSession,
  detectCapability,
  modeHint,
  requestPermissions,
  startSession,
  stopSession,
  useSpeechRecognitionEvent,
  type AsrCapability,
} from '@/asr';
import { Icon } from '@/components/Icon';
import {
  PUSH_BATCH_LIMIT,
  addToInbox,
  createCapture,
  deleteFragment,
  editFragment,
  listInbox,
  replaceFragmentWithParts,
  saveCaptureTranscript,
  type FragmentRow,
} from '@/db/repo';
import { capturePrompt, formatDuration } from '@/lib/date';
import { invalidate, useDbVersion } from '@/state/store';
import { useAsyncQuery } from '@/state/useAsyncQuery';
import { C, R, S, cardShadow } from '@/theme/tokens';

/**
 * Capture 頁 ＝ 紀錄區（PRD §5.4）。
 * 上面列表就係所有未 Push 嘅想法，跨 session 保留；語音同打字入嚟嘅唔分區。
 * `?autostart=1` → 入嚟即刻開始錄音（FAB 長按）。
 */
export default function CaptureScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ autostart?: string | string[] }>();
  const autostart = Array.isArray(params.autostart)
    ? params.autostart[0]
    : params.autostart;
  const insets = useSafeAreaInsets();
  const version = useDbVersion();

  const rows = useAsyncQuery(() => listInbox(), [version], [] as FragmentRow[]);
  const prompt = useMemo(() => capturePrompt(), []);

  const [cap, setCap] = useState<AsrCapability | null>(null);
  const [recording, setRecording] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [partial, setPartial] = useState('');
  const [elapsed, setElapsed] = useState(0);

  const finalRef = useRef('');
  const audioRef = useRef<string | null>(null);
  const captureIdRef = useRef<string | Promise<string> | null>(null);
  const startedAtRef = useRef(0);
  const keepRef = useRef(true);
  const capRef = useRef<AsrCapability | null>(null);
  const inputRefs = useRef<Record<string, TextInput | null>>({});
  const startRef = useRef<() => Promise<void>>(async () => {});
  const recordingRef = useRef(false);

  useEffect(() => {
    capRef.current = cap;
  }, [cap]);

  useEffect(() => {
    detectCapability().then(setCap);
  }, []);

  // 計時器：ASR 唔會報時長，自己數
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setElapsed(Date.now() - startedAtRef.current), 250);
    return () => clearInterval(t);
  }, [recording]);

  /* ------------------------------ 打字 / dictation ------------------------------ */

  /** 開一行新嘅想法並 focus —— 打字同鍵盤 dictation 都係行呢條路；唔使 title */
  const addRow = useCallback(async () => {
    const id = await addToInbox({ title: '', body: '', edited_by_user: true });
    invalidate();
    requestAnimationFrame(() => inputRefs.current[id]?.focus());
  }, []);

  /* ------------------------------ ASR 事件 ------------------------------ */

  useSpeechRecognitionEvent('start', () => {
    startedAtRef.current = Date.now();
    recordingRef.current = true;
    setRecording(true);
  });

  useSpeechRecognitionEvent('result', (e) => {
    const text = e.results?.[0]?.transcript ?? '';
    setPartial(text);
    // isFinal 嘅片段先累積落最終逐字稿；interim 只係畀眼睇
    if (e.isFinal && text) finalRef.current = `${finalRef.current}${text}`.trim();
  });

  useSpeechRecognitionEvent('audioend', (e) => {
    // web worker/SQLite 只接受 string；唔好把 Promise / Blob 塞入 DB
    audioRef.current = typeof e.uri === 'string' ? e.uri : null;
  });

  useSpeechRecognitionEvent('error', (e) => {
    if (e.error === 'no-speech') return; // 靜咗一陣唔算錯
    recordingRef.current = false;
    setRecording(false);
    // interrupted = 電話／Siri／系統搶咗 mic，或者先前播錄音改壞咗 session
    if (e.error === 'interrupted') {
      Alert.alert('錄音被打斷', '可能係電話、Siri，或者啱啱播緊錄音。再撳一次咪試下。');
      return;
    }
    Alert.alert('語音辨識出錯', `${e.error}${e.message ? `：${e.message}` : ''}`);
  });

  useSpeechRecognitionEvent('end', () => {
    recordingRef.current = false;
    setRecording(false);
    void finalize();
  });

  /* ------------------------------ 錄音流程 ------------------------------ */

  const start = useCallback(async () => {
    if (recordingRef.current) return;
    const capability = cap ?? (await detectCapability());
    setCap(capability);

    // 冇 native module → 開一個空白行畀用戶用鍵盤粒 🎤 講嘢。
    // 同一個 Apple 引擎，下游 AI 整理完全一樣。
    if (capability.mode === 'dictation') {
      await addRow();
      return;
    }

    if (!(await requestPermissions())) {
      Alert.alert('要開權限', '去設定畀 RWA 用麥克風同語音辨識先錄到音。');
      return;
    }

    finalRef.current = '';
    audioRef.current = null;
    keepRef.current = true;
    recordingRef.current = true;
    setPartial('');
    setElapsed(0);
    const captureId = await createCapture('voice');
    captureIdRef.current = captureId;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await startSession(capability);
  }, [cap, addRow]);

  startRef.current = start;

  // 長按 ＋ → 入 Capture 即刻開錄音模式（每次帶 autostart focus 一次）
  useFocusEffect(
    useCallback(() => {
      if (autostart !== '1') return;
      let cancelled = false;
      const t = setTimeout(() => {
        if (!cancelled) void startRef.current();
      }, 280);
      return () => {
        cancelled = true;
        clearTimeout(t);
      };
    }, [autostart]),
  );

  /** 錄完之後：存逐字稿 → 交畀 AI 拆成獨立想法 → 落紀錄區 */
  const finalize = useCallback(async () => {
    const rawId = captureIdRef.current;
    captureIdRef.current = null;
    const captureId = rawId ? await Promise.resolve(rawId) : null;
    if (typeof captureId !== 'string' || !captureId) return;

    const transcript = finalRef.current.trim();
    const durationMs = Date.now() - startedAtRef.current;
    const uri = audioRef.current;
    setPartial('');

    if (!keepRef.current) return;

    await saveCaptureTranscript(captureId, {
      transcript_raw: transcript,
      duration_ms: durationMs,
      audio_path: uri,
      asr_provider: capRef.current?.locale ?? 'unknown',
    });

    if (!transcript) {
      // 錄咗但一個字都認唔到 —— 唔好靜靜地掉咗，收返個錄音等用戶自己聽
      if (uri) {
        await addToInbox({
          title: '',
          body: '（認唔到字）',
          capture_id: captureId,
          audio_path: uri,
          audio_ms: durationMs,
        });
        invalidate();
      }
      return;
    }

    // 1. 即刻上屏：原文先入紀錄區，用戶零等待就見到自己講咗乜（想法唔使 title）
    const placeholderId = await addToInbox({
      title: '',
      body: transcript,
      capture_id: captureId,
      audio_path: uri,
      audio_ms: durationMs,
    });
    invalidate();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    // 2. 背景整理：AI 清走口水字、修錯字、拆成獨立想法／待辦，完成先換走原文
    setAnalyzing(true);
    try {
      const parts = await ai.splitTranscript(transcript);
      if (parts.length > 0) {
        await replaceFragmentWithParts(placeholderId, parts);
        invalidate();
      }
    } catch (err) {
      // 整理失敗唔緊要 —— 原文已經喺紀錄區，一個字都冇蝕
      console.warn('整理失敗，保留原文', err);
    } finally {
      setAnalyzing(false);
    }
  }, []);

  const stop = useCallback((keep: boolean) => {
    keepRef.current = keep;
    if (keep) stopSession();
    else abortSession();
  }, []);

  const onBlurRow = useCallback(async (row: FragmentRow, text: string) => {
    const body = text.trim();
    if (!body) {
      await deleteFragment(row.id);
    } else {
      // 想法唔使 title —— 淨係存 body
      await editFragment(row.id, { title: '', body });
    }
    invalidate();
  }, []);

  const canPush = rows.length > 0 && !recording && !analyzing;
  const overflow = Math.max(0, rows.length - PUSH_BATCH_LIMIT);
  const hint = cap ? modeHint(cap) : '';

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.topBar, { paddingTop: insets.top + S.sm }]}>
        <Pressable onPress={() => router.back()} hitSlop={12} disabled={recording}>
          <View style={[recording && { opacity: 0.3 }]}>
            <Icon name="x" size={22} color={C.textDim} />
          </View>
        </Pressable>
        {canPush ? (
          <Pressable onPress={() => router.push('/review')} hitSlop={12} style={styles.pushBtn}>
            <Text style={styles.pushText}>Push</Text>
          </Pressable>
        ) : (
          <View />
        )}
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled">
        <Text style={styles.prompt}>{prompt}</Text>

        {rows.map((row, i) => (
          <Row
            key={row.id}
            row={row}
            dimmed={i >= PUSH_BATCH_LIMIT}
            inputRef={(r) => {
              inputRefs.current[row.id] = r;
            }}
            onChangeText={async (t) => {
              await editFragment(row.id, { body: t });
            }}
            onBlurText={(t) => onBlurRow(row, t)}
            onSubmit={addRow}
          />
        ))}

        {/* 大片空白：點就開一行，唔顯示「點呢度打字」／白色卡 */}
        <Pressable
          onPress={addRow}
          disabled={recording || analyzing}
          style={styles.blankTap}
          accessibilityRole="button"
          accessibilityLabel="開始打字"
        />

        {analyzing ? <Text style={styles.analyzing}>AI 整理緊，拆成獨立想法…</Text> : null}

        {overflow > 0 ? (
          <Text style={styles.overflowHint}>
            一次最多 Push {PUSH_BATCH_LIMIT} 個，餘下 {overflow} 個會留喺紀錄區
          </Text>
        ) : null}
      </ScrollView>

      {recording ? (
        <View style={styles.recordArea}>
          <View style={styles.liveCard}>
            <Text style={styles.liveText}>{partial || '聽緊…'}</Text>
          </View>
          <Text style={styles.timer}>{formatDuration(elapsed)}</Text>
          <View style={styles.controls}>
            <Pressable onPress={() => stop(false)} style={[styles.sideBtn, styles.sideBtnLight]}>
              <Icon name="x" size={20} color={C.textDim} />
            </Pressable>
            <Pressable onPress={() => stop(true)} style={styles.micBtn}>
              <View style={styles.stopSquare} />
            </Pressable>
            <Pressable onPress={() => stop(true)} style={[styles.sideBtn, styles.sideBtnDark]}>
              <Icon name="check" size={20} color="#fff" />
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={styles.idleArea}>
          {/* 淨係粵語唔齊嗰陣先提示，減少平時干擾 */}
          {hint && !cap?.isCantonese ? <Text style={styles.hint}>{hint}</Text> : null}
          <Pressable onPress={start} style={styles.micBtn} disabled={analyzing}>
            <Icon name="mic" size={28} color="#fff" />
          </Pressable>
        </View>
      )}
      <View style={{ height: insets.bottom }} />
    </KeyboardAvoidingView>
  );
}

/* ------------------------------ 一行 ＝ 一個想法 ------------------------------ */

function Row({
  row,
  dimmed,
  inputRef,
  onChangeText,
  onBlurText,
  onSubmit,
}: {
  row: FragmentRow;
  dimmed: boolean;
  inputRef: (r: TextInput | null) => void;
  onChangeText: (t: string) => Promise<void>;
  onBlurText: (t: string) => Promise<void>;
  onSubmit: () => Promise<void>;
}) {
  const [text, setText] = useState(row.body);

  // AI 整理完會改 body —— 要 sync，唔好留住舊原文同新拆出嚟嘅行疊埋
  useEffect(() => {
    setText(row.body);
  }, [row.body, row.id]);

  return (
    <View style={[styles.row, dimmed && styles.rowDimmed]}>
      <TextInput
        ref={inputRef}
        value={text}
        onChangeText={async (t) => {
          setText(t);
          await onChangeText(t);
        }}
        onBlur={async () => await onBlurText(text)}
        onSubmitEditing={onSubmit}
        // 一行一個想法：Enter = 開下一行
        multiline
        submitBehavior="submit"
        returnKeyType="next"
        style={styles.rowInput}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: S.lg,
    paddingBottom: S.sm,
  },
  pushBtn: {
    backgroundColor: C.ink,
    borderRadius: R.pill,
    paddingHorizontal: S.lg,
    paddingVertical: 7,
  },
  pushText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  scroll: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingHorizontal: S.lg, paddingBottom: S.xl },
  prompt: { fontSize: 22, fontWeight: '600', color: C.text, marginBottom: S.xl },
  row: {
    paddingVertical: 10,
  },
  rowDimmed: { opacity: 0.45 },
  rowInput: {
    fontSize: 17,
    lineHeight: 26,
    color: C.text,
    padding: 0,
    margin: 0,
    backgroundColor: 'transparent',
  },
  blankTap: { flexGrow: 1, minHeight: 180 },
  analyzing: {
    marginTop: S.md,
    color: C.textDim,
    fontSize: 13,
    textAlign: 'center',
  },
  overflowHint: { marginTop: S.md, color: C.textFaint, fontSize: 12 },
  idleArea: { alignItems: 'center', paddingVertical: S.md, gap: S.sm },
  hint: { textAlign: 'center', fontSize: 11, color: C.textFaint, paddingHorizontal: S.xl },
  recordArea: { alignItems: 'center', paddingBottom: S.lg, gap: S.md },
  liveCard: {
    backgroundColor: C.subcard,
    borderRadius: R.sub,
    padding: S.md,
    marginHorizontal: S.lg,
    alignSelf: 'stretch',
    maxHeight: 120,
  },
  liveText: { fontSize: 15, lineHeight: 22, color: C.text },
  timer: { fontSize: 13, color: C.textDim },
  controls: { flexDirection: 'row', alignItems: 'center', gap: S.xl },
  micBtn: {
    width: 68,
    height: 68,
    borderRadius: R.pill,
    backgroundColor: C.ink,
    alignItems: 'center',
    justifyContent: 'center',
    ...cardShadow,
    shadowOpacity: 0.22,
  },
  stopSquare: { width: 22, height: 22, borderRadius: 4, backgroundColor: '#fff' },
  sideBtn: {
    width: 44,
    height: 44,
    borderRadius: R.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sideBtnLight: { backgroundColor: C.subcard },
  sideBtnDark: { backgroundColor: C.ink },
});
