import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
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
 */
export default function CaptureScreen() {
  const router = useRouter();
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

  /** 開一行新嘅想法並 focus —— 打字同鍵盤 dictation 都係行呢條路 */
  const addRow = useCallback(async () => {
    const id = await addToInbox({ title: '', body: '', edited_by_user: true });
    invalidate();
    requestAnimationFrame(() => inputRefs.current[id]?.focus());
  }, []);

  /* ------------------------------ ASR 事件 ------------------------------ */

  useSpeechRecognitionEvent('start', () => {
    startedAtRef.current = Date.now();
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
    setRecording(false);
    Alert.alert('語音辨識出錯', `${e.error}${e.message ? `：${e.message}` : ''}`);
  });

  useSpeechRecognitionEvent('end', () => {
    setRecording(false);
    void finalize();
  });

  /* ------------------------------ 錄音流程 ------------------------------ */

  const start = useCallback(async () => {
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
    setPartial('');
    setElapsed(0);
    const captureId = await createCapture('voice');
    captureIdRef.current = captureId;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await startSession(capability);
  }, [cap, addRow]);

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
          title: `錄音 ${formatDuration(durationMs)}`,
          body: '（認唔到字）',
          capture_id: captureId,
          audio_path: uri,
          audio_ms: durationMs,
        });
        invalidate();
      }
      return;
    }

    // 1. 即刻上屏：原文先入紀錄區，用戶零等待就見到自己講咗乜
    const placeholderId = await addToInbox({
      title: transcript.slice(0, 16),
      body: transcript,
      capture_id: captureId,
      audio_path: uri,
      audio_ms: durationMs,
    });
    invalidate();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    // 2. 背景整理：AI 清走口水字、修錯字、拆成獨立想法，完成先換走原文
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
    } else if (!row.title || row.edited_by_user) {
      await editFragment(row.id, { title: await ai.titleFor(body), body });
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
          <Text style={[styles.close, recording && { opacity: 0.3 }]}>✕</Text>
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
        <Pressable onPress={addRow} disabled={recording || analyzing}>
          <Text style={styles.prompt}>{prompt}</Text>
        </Pressable>

        {rows.length > 0 ? (
          <View style={styles.inbox}>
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
                onDelete={async () => {
                  await deleteFragment(row.id);
                  invalidate();
                }}
              />
            ))}
          </View>
        ) : (
          <Pressable
            onPress={addRow}
            disabled={recording || analyzing}
            style={styles.tapToType}
            accessibilityRole="button"
            accessibilityLabel="開始打字">
            <Text style={styles.tapToTypeText}>點呢度打字…</Text>
          </Pressable>
        )}

        {analyzing ? <Text style={styles.analyzing}>整理緊…</Text> : null}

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
              <Text style={styles.sideGlyphDark}>✕</Text>
            </Pressable>
            <Pressable onPress={() => stop(true)} style={styles.micBtn}>
              <View style={styles.stopSquare} />
            </Pressable>
            <Pressable onPress={() => stop(true)} style={[styles.sideBtn, styles.sideBtnDark]}>
              <Text style={styles.sideGlyphLight}>✓</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={styles.idleArea}>
          {hint ? <Text style={styles.hint}>{hint}</Text> : null}
          <Pressable onPress={start} style={styles.micBtn} disabled={analyzing}>
            <Text style={styles.micGlyph}>⏺</Text>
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
  onDelete,
}: {
  row: FragmentRow;
  dimmed: boolean;
  inputRef: (r: TextInput | null) => void;
  onChangeText: (t: string) => Promise<void>;
  onBlurText: (t: string) => Promise<void>;
  onSubmit: () => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [text, setText] = useState(row.body);

  return (
    <View style={[styles.row, dimmed && styles.rowDimmed]}>
      {row.audio_path ? (
        <Text style={styles.rowAudio}>⏺ {formatDuration(row.audio_ms ?? 0)}</Text>
      ) : null}
      <TextInput
        ref={inputRef}
        value={text}
        onChangeText={async (t) => {
          setText(t);
          await onChangeText(t);
        }}
        onBlur={async () => await onBlurText(text)}
        onSubmitEditing={onSubmit}
        // 一行一個想法：Enter = 開下一行，而唔係換行（PRD §5.4 狀態 C）
        multiline
        submitBehavior="submit"
        returnKeyType="next"
        placeholder="諗到啲乜？"
        placeholderTextColor={C.textFaint}
        style={styles.rowInput}
      />
      <Pressable onPress={onDelete} hitSlop={10}>
        <Text style={styles.rowDelete}>−</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: S.lg,
    paddingBottom: S.sm,
  },
  close: { fontSize: 20, color: C.textDim },
  pushBtn: {
    backgroundColor: C.ink,
    borderRadius: R.pill,
    paddingHorizontal: S.lg,
    paddingVertical: 7,
  },
  pushText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: S.lg, paddingBottom: S.xl },
  prompt: { fontSize: 20, fontWeight: '600', color: C.text, marginBottom: S.lg },
  inbox: { backgroundColor: C.card, borderRadius: R.card, paddingVertical: S.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: S.md,
    paddingVertical: 10,
    gap: S.sm,
  },
  rowDimmed: { opacity: 0.45 },
  rowAudio: { fontSize: 11, color: C.textFaint, paddingTop: 3 },
  rowInput: { flex: 1, fontSize: 15, lineHeight: 21, color: C.text, padding: 0 },
  rowDelete: { fontSize: 18, color: C.textFaint, paddingHorizontal: 4 },
  analyzing: { marginTop: S.md, color: C.textDim, fontSize: 13 },
  overflowHint: { marginTop: S.md, color: C.textFaint, fontSize: 12 },
  tapToType: {
    backgroundColor: C.card,
    borderRadius: R.card,
    paddingHorizontal: S.md,
    paddingVertical: 14,
  },
  tapToTypeText: { fontSize: 15, color: C.textFaint },
  idleArea: { alignItems: 'center', paddingVertical: S.md, gap: S.sm },
  hint: { textAlign: 'center', fontSize: 12, color: C.textFaint, paddingHorizontal: S.xl },
  recordArea: { alignItems: 'center', paddingBottom: S.lg, gap: S.md },
  liveCard: {
    backgroundColor: C.subcard,
    borderRadius: R.sub,
    padding: S.md,
    marginHorizontal: S.lg,
    alignSelf: 'stretch',
    maxHeight: 120,
  },
  liveText: { fontSize: 14, lineHeight: 20, color: C.textDim },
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
  micGlyph: { color: '#fff', fontSize: 26 },
  stopSquare: { width: 22, height: 22, borderRadius: 4, backgroundColor: '#fff' },
  sideBtn: {
    width: 44,
    height: 44,
    borderRadius: R.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sideBtnLight: { backgroundColor: C.card },
  sideBtnDark: { backgroundColor: C.ink },
  sideGlyphDark: { fontSize: 17, color: C.textDim },
  sideGlyphLight: { fontSize: 17, color: '#fff' },
});
