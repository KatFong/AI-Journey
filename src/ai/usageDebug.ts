/**
 * Debug 模式：喺 header 顯示今次 AI 入／出用量同港紙估算。
 * 開啟：`__DEV__` 或 `EXPO_PUBLIC_AI_DEBUG=1`
 *
 * 內部用固定 USD→HKD 換算；畫面唔顯示匯率／美金。
 */

export type TokenUsage = {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
};

export type AiUsageSnapshot = {
  label: string;
  prompt: number;
  completion: number;
  hkd: number;
  at: number;
};

/** USD / 1M tokens */
const PRICE_USD_PER_M: Record<string, { input: number; output: number }> = {
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'gpt-4o': { input: 2.5, output: 10 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6 },
  'gpt-4.1': { input: 2, output: 8 },
  'gpt-4.1-nano': { input: 0.1, output: 0.4 },
};

/** 內部換算用，唔顯示畀用戶 */
const USD_HKD = 7.8;

const ACTION_LABEL: Record<string, string> = {
  split: '拆稿',
  merge: '合併',
  title: 'title',
};

type Batch = {
  label: string;
  calls: number;
  prompt: number;
  completion: number;
  usd: number;
};

let batch: Batch | null = null;
let snapshot: AiUsageSnapshot | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function aiDebugEnabled(): boolean {
  if (typeof __DEV__ !== 'undefined' && __DEV__) return true;
  return process.env.EXPO_PUBLIC_AI_DEBUG === '1';
}

export function getAiUsageSnapshot(): AiUsageSnapshot | null {
  return snapshot;
}

export function subscribeAiUsage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function priceFor(model: string): { input: number; output: number } {
  const key = Object.keys(PRICE_USD_PER_M).find((k) => model.startsWith(k));
  return key ? PRICE_USD_PER_M[key]! : PRICE_USD_PER_M['gpt-4o-mini']!;
}

function estimateUsd(model: string, usage: TokenUsage): number {
  const p = priceFor(model);
  return (usage.prompt_tokens / 1e6) * p.input + (usage.completion_tokens / 1e6) * p.output;
}

function publish(opts: {
  label: string;
  prompt: number;
  completion: number;
  usd: number;
}) {
  snapshot = {
    label: opts.label,
    prompt: opts.prompt,
    completion: opts.completion,
    hkd: opts.usd * USD_HKD,
    at: Date.now(),
  };
  emit();
}

export function formatAiUsageLine(s: AiUsageSnapshot): string {
  const hkd =
    s.hkd < 0.01 ? `HK$${s.hkd.toFixed(4)}` : s.hkd < 1 ? `HK$${s.hkd.toFixed(3)}` : `HK$${s.hkd.toFixed(2)}`;
  return `${s.label}  入${s.prompt} · 出${s.completion}  ${hkd}`;
}

export function beginAiUsageBatch(label: string) {
  if (!aiDebugEnabled()) return;
  batch = { label, calls: 0, prompt: 0, completion: 0, usd: 0 };
}

export function endAiUsageBatch() {
  if (!aiDebugEnabled() || !batch) return;
  const b = batch;
  batch = null;
  if (b.calls === 0) return;
  publish({
    label: b.label,
    prompt: b.prompt,
    completion: b.completion,
    usd: b.usd,
  });
}

export function recordAiUsage(action: string, model: string, usage: TokenUsage) {
  if (!aiDebugEnabled()) return;
  if (!usage.total_tokens && !usage.prompt_tokens && !usage.completion_tokens) return;

  const usd = estimateUsd(model, usage);
  const label = ACTION_LABEL[action] ?? action;

  if (batch) {
    batch.calls += 1;
    batch.prompt += usage.prompt_tokens;
    batch.completion += usage.completion_tokens;
    batch.usd += usd;
    return;
  }

  publish({
    label,
    prompt: usage.prompt_tokens,
    completion: usage.completion_tokens,
    usd,
  });
}
