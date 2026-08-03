import type { IdeaWithUpdates } from '@/db/repo';
import { CONFIDENCE_FLOOR, type AIProvider, type Fragment, type MergeSuggestion } from './types';

/**
 * 本地啟發式 AI —— 無 API key 都跑到成個 Push loop，方便 dev / 離線 fallback。
 * 真嘅實作喺 W4/W5 用 Claude API（見 ./claude.ts），介面一樣，UI 唔使改。
 *
 * 相似度用「CJK bigram + 拉丁字詞」嘅 Jaccard，對中英夾雜有基本效果。
 */

const STOP = new Set([
  '嘅', '係', '喺', '咗', '啦', '呢', '個', '哋', '嘢', '就', '都', '而', '但', '同',
  '我', '你', '佢', '的', '了', '是', '在', '和', '有', '會', '要', '好',
  'the', 'a', 'an', 'is', 'to', 'of', 'and', 'i', 'it', 'that', 'this',
]);

const TODO_RE =
  /^(記住|記得|要去|要做|記得要|唔好唔記得|todo\b|to-?do\b|\[ \]|☐|□)|^(買|約|打去|交|寄|預約|報名|繳|交返)/i;

function tokenize(text: string): Set<string> {
  const out = new Set<string>();
  const lower = text.toLowerCase();

  for (const w of lower.match(/[a-z0-9']+/g) ?? []) {
    if (w.length > 1 && !STOP.has(w)) out.add(w);
  }

  // CJK 用 bigram：中文冇空格分詞，bigram 係最平嘅可用近似
  const cjk = lower.replace(/[^一-鿿]/g, ' ');
  for (const run of cjk.split(/\s+/)) {
    for (let i = 0; i < run.length - 1; i++) {
      const bg = run.slice(i, i + 2);
      if (!STOP.has(bg[0]) || !STOP.has(bg[1])) out.add(bg);
    }
  }
  return out;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function sharedTerms(a: Set<string>, b: Set<string>, limit = 3): string[] {
  const out: string[] = [];
  for (const t of a) {
    if (b.has(t) && /[一-鿿]{2}|[a-z]{3,}/.test(t)) out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}

function makeTitle(body: string): string {
  const firstLine = body.split(/[\n。！？.!?]/)[0].trim();
  return firstLine.length <= 18 ? firstLine || '未命名知識卡' : `${firstLine.slice(0, 18)}…`;
}

function looksLikeTodo(body: string): boolean {
  const t = body.trim();
  if (t.length > 80) return false; // 長段通常係想法，唔係單一 to-do
  return TODO_RE.test(t) || /要去|記得|記得要|記得買/.test(t);
}

function changelogFrom(body: string): string {
  const line = body.split(/[\n。！？.!?]/)[0].trim();
  return line.length <= 24 ? line || '新補充' : `${line.slice(0, 24)}…`;
}

/** 將卡片嘅 title + body + change log title 併埋做比對用嘅文本 */
function ideaCorpus(idea: IdeaWithUpdates): string {
  return [idea.title, idea.body, ...idea.updates.map((u) => u.title)].join('\n');
}

export const localProvider: AIProvider = {
  name: 'local-heuristic',

  async splitTranscript(transcript) {
    const chunks = transcript
      .split(/\n+|(?<=[。！？!?])\s*/)
      .map((s) => s.trim())
      .filter(Boolean);

    // 太短嘅句併返上一段 —— PRD §12「寧可少拆」
    const merged: string[] = [];
    for (const c of chunks) {
      if (merged.length > 0 && c.length < 12) merged[merged.length - 1] += c;
      else merged.push(c);
    }

    // 想法唔使 title；kind 用啟發式分 thought / todo
    return merged.map((body) => ({
      title: '',
      body,
      kind: looksLikeTodo(body) ? ('todo' as const) : ('thought' as const),
    }));
  },

  async titleFor(body) {
    return makeTitle(body);
  },

  async suggestMerges(fragments, ideas) {
    const ideaTokens = ideas.map((i) => ({ idea: i, tokens: tokenize(ideaCorpus(i)) }));

    return fragments.map<MergeSuggestion>((f) => {
      const kind = f.kind ?? 'thought';

      // 待辦：唔併入知識卡
      if (kind === 'todo') {
        return {
          fragment: f,
          action: 'create_todo',
          target: null,
          confidence: 0.9,
          rationale: '睇落係一件要做嘅事',
          merged_body: null,
          changelog_title: changelogFrom(f.body),
        };
      }

      const fTokens = tokenize(f.body);

      let best: { idea: IdeaWithUpdates; score: number; tokens: Set<string> } | null = null;
      for (const { idea, tokens } of ideaTokens) {
        const score = jaccard(fTokens, tokens);
        if (!best || score > best.score) best = { idea, score, tokens };
      }

      // Jaccard 喺短文本上數值偏細，×2.2 拉返去 0–1 嘅可用範圍
      const confidence = best ? Math.min(1, best.score * 2.2) : 0;

      if (!best || confidence < CONFIDENCE_FLOOR) {
        return {
          fragment: f,
          action: 'create_idea',
          target: null,
          confidence,
          rationale: best
            ? '同現有知識卡唔算夾，開新卡穩陣啲'
            : '仲未有其他知識卡可以夾',
          merged_body: null,
          changelog_title: changelogFrom(f.body),
        };
      }

      const terms = sharedTerms(fTokens, best.tokens);
      return {
        fragment: f,
        action: 'merge_into_idea',
        target: best.idea,
        confidence,
        rationale: terms.length
          ? `兩者都講到「${terms.join('」「')}」`
          : '內容主題相近',
        // 本地版唔識重寫，只做安全嘅追加；Claude 版會真正融合改寫
        merged_body: `${best.idea.body.trim()}\n\n${f.body.trim()}`.trim(),
        changelog_title: changelogFrom(f.body),
      };
    });
  },
};
