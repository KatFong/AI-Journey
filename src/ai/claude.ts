import type { IdeaWithUpdates } from '@/db/repo';
import { CONFIDENCE_FLOOR, type AIProvider, type Fragment, type MergeSuggestion } from './types';
import {
  beginAiUsageBatch,
  endAiUsageBatch,
  recordAiUsage,
  type TokenUsage,
} from './usageDebug';

/**
 * Remote AI provider（經 Supabase Edge Function → OpenAI）。
 *
 * **API key 唔會入 app。** 呢度只係 fetch 一個 Edge Function endpoint，
 * key 存喺 Supabase secrets（OPENAI_API_KEY）。
 *
 * 設定：EXPO_PUBLIC_AI_ENDPOINT=https://<project>.supabase.co/functions/v1/ai
 */

const ENDPOINT = process.env.EXPO_PUBLIC_AI_ENDPOINT ?? '';
const ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const claudeConfigured = ENDPOINT.length > 0;

/** 檢索候選卡（PRD §6[D]）：近期活躍 + 關鍵詞命中，上限 10 張，控制 LLM context。 */
function pickCandidates(fragment: Fragment, ideas: IdeaWithUpdates[], limit = 10) {
  const text = `${fragment.title}\n${fragment.body}`.toLowerCase();
  const terms = new Set(
    [...(text.match(/[a-z0-9]{3,}/g) ?? []), ...(text.match(/[一-鿿]{2}/g) ?? [])],
  );

  const scored = ideas.map((idea) => {
    const corpus = [idea.title, idea.body, ...idea.updates.map((u) => u.title)]
      .join('\n')
      .toLowerCase();
    let hits = 0;
    for (const t of terms) if (corpus.includes(t)) hits += 1;

    const daysOld = (Date.now() - new Date(idea.last_activity_at).getTime()) / 86400000;
    const recency = daysOld <= 7 ? 2 : daysOld <= 30 ? 1 : 0;
    return { idea, score: hits + recency };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.idea);
}

type AiEnvelope<T> = {
  result?: T;
  usage?: TokenUsage;
  model?: string;
} & T;

async function callAI<T>(action: string, payload: unknown): Promise<T> {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(ANON_KEY ? { Authorization: `Bearer ${ANON_KEY}`, apikey: ANON_KEY } : {}),
    },
    body: JSON.stringify({ action, payload }),
  });
  if (!res.ok) {
    throw new Error(`AI ${action} 失敗 (${res.status}): ${await res.text()}`);
  }

  const raw = (await res.json()) as AiEnvelope<T>;

  // 新 envelope：{ result, usage, model }；舊版直接回 result 物件都兼容
  const hasEnvelope =
    raw &&
    typeof raw === 'object' &&
    'result' in raw &&
    raw.result !== undefined &&
    ('usage' in raw || 'model' in raw);

  const result = (hasEnvelope ? raw.result : raw) as T;

  if (hasEnvelope && raw.usage) {
    await recordAiUsage(action, raw.model ?? 'unknown', raw.usage);
  }

  return result;
}

export const claudeProvider: AIProvider = {
  name: 'openai',

  async splitTranscript(transcript) {
    const { fragments } = await callAI<{
      fragments: { title: string; body: string; kind?: 'thought' | 'todo' }[];
    }>('split', { transcript });
    return fragments.map((f) => ({
      title: f.title ?? '',
      body: f.body,
      kind: f.kind ?? 'thought',
    }));
  },

  async titleFor(body) {
    const { title } = await callAI<{ title: string }>('title', { body });
    return title;
  },

  async suggestMerges(fragments, ideas) {
    const results: MergeSuggestion[] = [];
    beginAiUsageBatch('合併判斷');

    try {
      // 逐個 fragment 判斷；每個只帶自己嘅候選卡入 context
      for (const fragment of fragments) {
        if (fragment.kind === 'todo') {
          results.push({
            fragment,
            action: 'create_todo',
            target: null,
            confidence: 0.9,
            rationale: '睇落係一件要做嘅事',
            merged_body: null,
            changelog_title: fragment.body.slice(0, 24),
          });
          continue;
        }

        const candidates = pickCandidates(fragment, ideas);

        const out = await callAI<{
          action: 'merge_into_idea' | 'create_idea' | 'create_todo';
          target_idea_id: string | null;
          confidence: number;
          rationale: string;
          merged_body: string | null;
          changelog_title: string;
        }>('merge', {
          fragment: { title: fragment.title, body: fragment.body, kind: fragment.kind ?? 'thought' },
          candidates: candidates.map((c) => ({
            id: c.id,
            title: c.title,
            body: c.body,
            recent_changes: c.updates.slice(0, 3).map((u) => u.title),
          })),
        });

        const target = out.target_idea_id
          ? (candidates.find((c) => c.id === out.target_idea_id) ?? null)
          : null;

        if (out.action === 'create_todo') {
          results.push({
            fragment,
            action: 'create_todo',
            target: null,
            confidence: out.confidence,
            rationale: out.rationale,
            merged_body: null,
            changelog_title: out.changelog_title || fragment.body.slice(0, 24),
          });
          continue;
        }

        // 低信心強制降級為開新卡（PRD §6[E]）—— 客戶端再把關一次，唔淨係信 LLM
        const lowConfidence = out.confidence < CONFIDENCE_FLOOR;
        const action =
          out.action === 'merge_into_idea' && target && !lowConfidence
            ? 'merge_into_idea'
            : 'create_idea';

        results.push({
          fragment,
          action,
          target: action === 'merge_into_idea' ? target : null,
          confidence: out.confidence,
          rationale: lowConfidence ? '唔太肯定，所以開新卡' : out.rationale,
          merged_body: action === 'merge_into_idea' ? out.merged_body : null,
          changelog_title: out.changelog_title || fragment.title || fragment.body.slice(0, 24),
        });
      }
    } finally {
      await endAiUsageBatch();
    }

    return results;
  },
};
