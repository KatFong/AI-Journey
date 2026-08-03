/**
 * 粵語語音輸入（PRD §6[A][B]）—— 雙軌設計。
 *
 * **軌道 1：native**（`expo-speech-recognition` → iOS `SFSpeechRecognizer`）
 *   即時字幕 + 保存錄音檔，大 mic 掣 UI，長錄唔會斷。要 native dev build。
 *
 * **軌道 2：鍵盤 dictation**（iOS 鍵盤上面粒 🎤）
 *   同一個 Apple 引擎，所以轉錄質素一樣。唔使 native build，Expo Go 行到。
 *   代價：冇錄音檔、要用戶自己撳鍵盤粒咪、靜一陣會自動停。
 *
 * 下游全部一樣 —— AI 清理、拆分、合併判斷都係處理文字，兩軌完全共用。
 *
 * 呢個 module 用 lazy require：native module 唔喺度嘅時候唔可以喺 import 時 crash，
 * 一定要好聲好氣退落 dictation。
 */

import { prepareForRecording } from '@/lib/audio';

export type InputMode = 'native' | 'dictation';

export type AsrCapability = {
  mode: InputMode;
  /** 實際會用嘅 locale；null = 交畀用戶自己揀鍵盤 */
  locale: string | null;
  /** 係咪真正嘅粵語（唔係退而求其次用中文） */
  isCantonese: boolean;
  canPersistAudio: boolean;
};

/** 按優先次序試：正統粵語 → 香港中文 → 台灣中文（最後 fallback，會出書面語） */
const CANTONESE_LOCALES = ['yue-Hant-HK', 'yue-HK', 'zh-HK', 'zh-Hant-HK', 'zh-TW'];

const DICTATION_FALLBACK: AsrCapability = {
  mode: 'dictation',
  locale: null,
  isCantonese: false,
  canPersistAudio: false,
};

type NativeModule = {
  isRecognitionAvailable(): boolean;
  supportsRecording(): boolean;
  getSupportedLocales(o: object): Promise<{ locales: string[] }>;
  requestPermissionsAsync(): Promise<{ granted: boolean }>;
  start(o: object): void;
  stop(): void;
  abort(): void;
};

let nativeCache: { module: NativeModule | null; hook: unknown } | undefined;

/** 唔存在就靜靜返 null —— Expo Go 冇呢個 native module 係預期之內，唔算錯 */
function loadNative() {
  if (nativeCache !== undefined) return nativeCache;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require('expo-speech-recognition');
    nativeCache = { module: m.ExpoSpeechRecognitionModule, hook: m.useSpeechRecognitionEvent };
  } catch {
    nativeCache = { module: null, hook: null };
  }
  return nativeCache;
}

let cached: AsrCapability | null = null;

export async function detectCapability(): Promise<AsrCapability> {
  if (cached) return cached;

  const { module } = loadNative();
  if (!module) {
    cached = DICTATION_FALLBACK;
    return cached;
  }

  try {
    if (!module.isRecognitionAvailable()) {
      cached = DICTATION_FALLBACK;
      return cached;
    }
    const { locales } = await module.getSupportedLocales({});
    const match = CANTONESE_LOCALES.find((l) => locales.includes(l)) ?? null;
    cached = {
      mode: 'native',
      locale: match,
      isCantonese: match !== null && match.startsWith('yue'),
      canPersistAudio: module.supportsRecording(),
    };
  } catch {
    cached = DICTATION_FALLBACK;
  }
  return cached;
}

export async function requestPermissions(): Promise<boolean> {
  const { module } = loadNative();
  if (!module) return true; // dictation 唔使我哋攞權限，系統鍵盤自己搞掂
  try {
    return (await module.requestPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

export async function startSession(cap: AsrCapability) {
  const { module } = loadNative();
  if (!module || cap.mode !== 'native') return;

  // 若之前播過錄音，expo-audio 會把 session 鎖死唔准錄 —— 先清場
  try {
    await prepareForRecording();
  } catch {
    // 唔阻住開 ASR
  }

  module.start({
    lang: cap.locale ?? 'zh-TW',
    interimResults: true,
    // 講低想法通常會停頓思考，唔可以一停就 cut
    continuous: true,
    // 唔強制 on-device：雲端 model 對粵語通常準啲，冇網先自動退返落 on-device
    requiresOnDeviceRecognition: false,
    addsPunctuation: true,
    // 明確要 playAndRecord，避免同先前 playback category 衝突
    iosCategory: {
      category: 'playAndRecord',
      categoryOptions: ['defaultToSpeaker', 'allowBluetooth'],
      mode: 'measurement',
    },
    recordingOptions: cap.canPersistAudio
      ? { persist: true, outputSampleRate: 16000, outputEncoding: 'pcmFormatInt16' }
      : undefined,
  });
}

export function stopSession() {
  loadNative().module?.stop();
}

export function abortSession() {
  loadNative().module?.abort();
}

/**
 * Native 嘅事件 hook。Hook 唔可以有條件噉叫，所以 native module 唔喺度嗰陣
 * 要返一個乜都唔做嘅版本，畀 Capture 頁無條件噉叫。
 */
export type AsrEvent = {
  results?: { transcript: string }[];
  isFinal?: boolean;
  /** `audioend` 帶返保存好嘅錄音檔路徑 */
  uri?: string | null;
  error?: string;
  message?: string;
};

export function useSpeechRecognitionEvent(
  event: 'start' | 'end' | 'result' | 'error' | 'audiostart' | 'audioend',
  listener: (e: AsrEvent) => void,
): void {
  const { hook } = loadNative();
  if (typeof hook === 'function') {
    (hook as (e: string, l: (x: AsrEvent) => void) => void)(event, listener);
  }
}

/** UI 文案 —— 講真話，唔好扮有嘢冇嘢。 */
export function modeHint(cap: AsrCapability): string {
  if (cap.mode === 'dictation') {
    return '撳鍵盤上面粒 🎤 講嘢（記得切去粵語鍵盤）';
  }
  if (!cap.locale) {
    return '部機搵唔到粵語語音辨識，去「設定 › 一般 › 鍵盤 › 聽寫語言」加返廣東話';
  }
  if (!cap.isCantonese) {
    return `用緊 ${cap.locale}（唔係粵語）— 轉錄可能會變書面語`;
  }
  return '';
}
