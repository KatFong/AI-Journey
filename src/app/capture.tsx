import * as Haptics from 'expo-haptics';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Pressable,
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
import { DismissKeyboard } from '@/components/DismissKeyboard';
import { Icon } from '@/components/Icon';
import {
  addToInbox,
  createCapture,
  replaceFragmentWithParts,
  saveCaptureTranscript,
} from '@/db/repo';
import { formatDuration } from '@/lib/date';
import { invalidate } from '@/state/store';
import { C, R, S, cardShadow } from '@/theme/tokens';

/**
 * Capture ＝ 專門錄音 UI。
 * 咪掣：短按 → 鎖定錄音（出 stop 掣再 cut）；長按 → 按住錄，鬆開即 cut。
 * `?autostart=1` → 入嚟即刻鎖定錄音（FAB 長按）。
 */
export default function CaptureScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ autostart?: string | string[] }>();
  const autostart = Array.isArray(params.autostart)
    ? params.autostart[0]
    : params.autostart;
  const insets = useSafeAreaInsets();

  const [cap, setCap] = useState<AsrCapability | null>(null);
  const [recording, setRecording] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [partial, setPartial] = useState('');
  const [elapsed, setElapsed] = useState(0);
  /** dictation／打字模式：今次 session 嘅草稿（唔載入舊 inbox） */
  const [draft, setDraft] = useState('');
  const [typingMode, setTypingMode] = useState(false);
  /** locked＝短按鎖定，要撳 stop；hold＝長按按住，鬆開就停 */
  const [recordMode, setRecordMode] = useState<'locked' | 'hold' | null>(null);

  const finalRef = useRef('');
  const audioRef = useRef<string | null>(null);
  const captureIdRef = useRef<string | Promise<string> | null>(null);
  const startedAtRef = useRef(0);
  const keepRef = useRef(true);
  const capRef = useRef<AsrCapability | null>(null);
  const draftRef = useRef<TextInput | null>(null);
  const startRef = useRef<(mode: 'locked' | 'hold') => Promise<void>>(async () => {});
  const recordingRef = useRef(false);
  const recordModeRef = useRef<'locked' | 'hold' | null>(null);
  /** 長按鬆開早過 ASR start → 開始後即刻停 */
  const holdReleasedRef = useRef(false);

  useEffect(() => {
    capRef.current = cap;
  }, [cap]);

  useEffect(() => {
    detectCapability().then(setCap);
  }, []);

  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setElapsed(Date.now() - startedAtRef.current), 250);
    return () => clearInterval(t);
  }, [recording]);

  const openTyping = useCallback(() => {
    setTypingMode(true);
    requestAnimationFrame(() => draftRef.current?.focus());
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
    if (e.isFinal && text) finalRef.current = `${finalRef.current}${text}`.trim();
  });

  useSpeechRecognitionEvent('audioend', (e) => {
    audioRef.current = typeof e.uri === 'string' ? e.uri : null;
  });

  useSpeechRecognitionEvent('error', (e) => {
    if (e.error === 'no-speech') return;
    recordingRef.current = false;
    recordModeRef.current = null;
    setRecording(false);
    setRecordMode(null);
    if (e.error === 'interrupted') {
      Alert.alert('錄音被打斷', '可能係電話、Siri，或者啱啱播緊錄音。再撳一次咪試下。');
      return;
    }
    Alert.alert('語音辨識出錯', `${e.error}${e.message ? `：${e.message}` : ''}`);
  });

  useSpeechRecognitionEvent('end', () => {
    recordingRef.current = false;
    recordModeRef.current = null;
    setRecording(false);
    setRecordMode(null);
    void finalize();
  });

  /* ------------------------------ 錄音流程 ------------------------------ */

  const start = useCallback(
    async (mode: 'locked' | 'hold') => {
      if (recordingRef.current || analyzing) return;
      const capability = cap ?? (await detectCapability());
      setCap(capability);

      // 冇 native module → 改用今次 session 打字／鍵盤 🎤
      if (capability.mode === 'dictation') {
        openTyping();
        return;
      }

      if (!(await requestPermissions())) {
        Alert.alert('要開權限', '去設定畀 RWA 用麥克風同語音辨識先錄到音。');
        return;
      }

      setTypingMode(false);
      setDraft('');
      finalRef.current = '';
      audioRef.current = null;
      keepRef.current = true;
      recordingRef.current = true;
      recordModeRef.current = mode;
      setRecordMode(mode);
      setPartial('');
      setElapsed(0);
      const captureId = await createCapture('voice');
      captureIdRef.current = captureId;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      await startSession(capability);

      // 長按已經鬆手前 ASR 先開始 → 即刻 cut
      if (mode === 'hold' && holdReleasedRef.current) {
        keepRef.current = true;
        stopSession();
      }
    },
    [cap, analyzing, openTyping],
  );

  startRef.current = start;

  useFocusEffect(
    useCallback(() => {
      if (autostart !== '1') return;
      let cancelled = false;
      const t = setTimeout(() => {
        if (!cancelled) void startRef.current('locked');
      }, 280);
      return () => {
        cancelled = true;
        clearTimeout(t);
      };
    }, [autostart]),
  );

  /** 錄完：存逐字稿 → AI 拆想法入「想法」tab；呢頁保持乾淨 */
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

    const placeholderId = await addToInbox({
      title: '',
      body: transcript,
      capture_id: captureId,
      audio_path: uri,
      audio_ms: durationMs,
    });
    invalidate();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    setAnalyzing(true);
    try {
      const parts = await ai.splitTranscript(transcript);
      if (parts.length > 0) {
        await replaceFragmentWithParts(placeholderId, parts);
        invalidate();
      }
    } catch (err) {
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

  const onMicPress = useCallback(() => {
    if (analyzing) return;
    // 短按：開始鎖定錄音；已鎖定緊就當 stop
    if (recordingRef.current) {
      if (recordModeRef.current === 'locked') stop(true);
      return;
    }
    holdReleasedRef.current = false;
    void start('locked');
  }, [analyzing, start, stop]);

  const onMicLongPress = useCallback(() => {
    if (analyzing || recordingRef.current) return;
    holdReleasedRef.current = false;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void start('hold');
  }, [analyzing, start]);

  const onMicPressOut = useCallback(() => {
    if (recordModeRef.current !== 'hold') return;
    holdReleasedRef.current = true;
    if (recordingRef.current) stop(true);
  }, [stop]);

  /** 打字／dictation：送出今次草稿入想法，畫面清空 */
  const commitDraft = useCallback(async () => {
    const body = draft.trim();
    if (!body) {
      setTypingMode(false);
      setDraft('');
      return;
    }
    setAnalyzing(true);
    try {
      const placeholderId = await addToInbox({
        title: '',
        body,
        edited_by_user: true,
      });
      invalidate();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      try {
        const parts = await ai.splitTranscript(body);
        if (parts.length > 0) {
          await replaceFragmentWithParts(placeholderId, parts);
          invalidate();
        }
      } catch (err) {
        console.warn('整理失敗，保留原文', err);
      }
    } finally {
      setDraft('');
      setTypingMode(false);
      setAnalyzing(false);
    }
  }, [draft]);

  const hint = cap ? modeHint(cap) : '';
  const liveText = recording
    ? partial || '聽緊…'
    : analyzing
      ? 'AI 整理緊…'
      : typingMode
        ? null
        : '撳一下開始 · 長按按住講';

  return (
    <DismissKeyboard>
    <View style={[styles.root, { paddingTop: insets.top + S.sm, paddingBottom: insets.bottom }]}>
      <View style={styles.topBar}>
        <Pressable
          onPress={() => {
            Keyboard.dismiss();
            router.back();
          }}
          hitSlop={12}
          disabled={recording}
          accessibilityRole="button"
          accessibilityLabel="關閉">
          <View style={[recording && { opacity: 0.3 }]}>
            <Icon name="x" size={22} color={C.textDim} />
          </View>
        </Pressable>
        {!recording && !analyzing ? (
          <Pressable
            onPress={openTyping}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="打字">
            <Icon name="edit-3" size={20} color={C.textDim} />
          </Pressable>
        ) : (
          <View style={styles.topSpacer} />
        )}
      </View>

      <Pressable style={styles.stage} onPress={Keyboard.dismiss}>
        {typingMode && !recording ? (
          <TextInput
            ref={draftRef}
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={() => void commitDraft()}
            multiline
            autoFocus
            blurOnSubmit
            placeholder="寫低而家諗緊嘅…"
            placeholderTextColor={C.textFaint}
            style={styles.draftInput}
            submitBehavior="blurAndSubmit"
            returnKeyType="done"
            editable={!analyzing}
          />
        ) : (
          <Text style={[styles.liveText, analyzing && styles.liveMuted]}>{liveText}</Text>
        )}
        {recording ? (
          <Text style={styles.timer}>
            {formatDuration(elapsed)}
            {recordMode === 'hold' ? ' · 鬆開即停' : ''}
          </Text>
        ) : null}
      </Pressable>

      {typingMode && !recording ? (
        <View style={styles.controls}>
          <Pressable
            onPress={() => {
              setDraft('');
              setTypingMode(false);
            }}
            style={[styles.sideBtn, styles.sideBtnLight]}
            disabled={analyzing}>
            <Icon name="x" size={20} color={C.textDim} />
          </Pressable>
          <Pressable
            onPress={() => void commitDraft()}
            style={styles.micBtn}
            disabled={analyzing || !draft.trim()}>
            <Icon name="check" size={28} color="#fff" />
          </Pressable>
          <View style={styles.sideBtn} />
        </View>
      ) : recordMode === 'locked' && recording ? (
        <View style={styles.controls}>
          <Pressable onPress={() => stop(false)} style={[styles.sideBtn, styles.sideBtnLight]}>
            <Icon name="x" size={20} color={C.textDim} />
          </Pressable>
          <Pressable
            onPress={() => stop(true)}
            style={styles.micBtn}
            accessibilityRole="button"
            accessibilityLabel="停止錄音">
            <View style={styles.stopSquare} />
          </Pressable>
          <Pressable onPress={() => stop(true)} style={[styles.sideBtn, styles.sideBtnDark]}>
            <Icon name="check" size={20} color="#fff" />
          </Pressable>
        </View>
      ) : (
        <View style={styles.idleArea}>
          {hint && !cap?.isCantonese && !recording ? (
            <Text style={styles.hint}>{hint}</Text>
          ) : null}
          <Pressable
            onPress={onMicPress}
            onLongPress={onMicLongPress}
            onPressOut={onMicPressOut}
            delayLongPress={200}
            style={[styles.micBtn, analyzing && styles.micDisabled]}
            disabled={analyzing}
            accessibilityRole="button"
            accessibilityLabel={
              recording ? '鬆開停止錄音' : '開始錄音。長按按住講，鬆開停止'
            }>
            {recording ? (
              <View style={styles.stopSquare} />
            ) : (
              <Icon name="mic" size={28} color="#fff" />
            )}
          </Pressable>
        </View>
      )}
    </View>
    </DismissKeyboard>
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
  topSpacer: { width: 22, height: 22 },
  stage: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: S.xl,
    gap: S.md,
  },
  liveText: {
    fontSize: 22,
    lineHeight: 32,
    fontWeight: '500',
    color: C.text,
    textAlign: 'center',
  },
  liveMuted: { color: C.textDim, fontWeight: '400' },
  draftInput: {
    fontSize: 22,
    lineHeight: 32,
    fontWeight: '500',
    color: C.text,
    textAlign: 'center',
    minHeight: 120,
    padding: 0,
  },
  timer: { textAlign: 'center', fontSize: 13, color: C.textDim },
  idleArea: { alignItems: 'center', paddingVertical: S.lg, gap: S.sm },
  hint: { textAlign: 'center', fontSize: 11, color: C.textFaint, paddingHorizontal: S.xl },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: S.xl,
    paddingVertical: S.lg,
  },
  micBtn: {
    width: 72,
    height: 72,
    borderRadius: R.pill,
    backgroundColor: C.ink,
    alignItems: 'center',
    justifyContent: 'center',
    ...cardShadow,
    shadowOpacity: 0.22,
  },
  micDisabled: { opacity: 0.45 },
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
