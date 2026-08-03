import { claudeConfigured, claudeProvider } from './claude';
import { localProvider } from './local';
import type { AIProvider } from './types';

/**
 * 設定咗 EXPO_PUBLIC_AI_ENDPOINT 就用遠端 OpenAI（經 Edge Function），否則用本地啟發式。
 * 咁樣冇 key 都跑到成個 Push loop，而接咗 key 之後 UI 一行都唔使改。
 */
export const ai: AIProvider = claudeConfigured ? claudeProvider : localProvider;

export const aiProviderName = ai.name;

export * from './types';
