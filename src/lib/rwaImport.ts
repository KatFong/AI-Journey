/**
 * RWA 匯入格式（version 1）。
 *
 * 檔案係一份 JSON（副檔名 .json），頂層：
 *   format: "rwa-import"（必填，用來認格式）
 *   version: 1
 *   knowledge_cards?: 知識卡（入首頁）
 *   thoughts?: 未 Push 想法（入「想法」）
 *   todos?: 待辦（入「待辦」）
 *
 * 見 assets/rwa-import-template.json；App「我」頁可分享 template／匯入檔案。
 */

import {
  addToInbox,
  addUpdate,
  createIdea,
  createTodo,
  setTodoDone,
} from '@/db/repo';
import { toLocalDate } from '@/lib/date';

export const RWA_IMPORT_FORMAT = 'rwa-import';
export const RWA_IMPORT_VERSION = 1;

export type RwaImportCard = {
  title: string;
  body?: string;
  updates?: { title: string; body?: string }[];
};

export type RwaImportThought = {
  body: string;
  kind?: 'thought' | 'todo';
};

export type RwaImportTodo = {
  body: string;
  done?: boolean;
  /** YYYY-MM-DD；未填＝今日 */
  day?: string;
  done_day?: string;
  /** main | side | misc；未填＝misc */
  lane?: 'main' | 'side' | 'misc';
};

export type RwaImportFile = {
  format: typeof RWA_IMPORT_FORMAT;
  version: number;
  knowledge_cards?: RwaImportCard[];
  thoughts?: RwaImportThought[];
  todos?: RwaImportTodo[];
};

export type ImportResult = {
  cards: number;
  thoughts: number;
  todos: number;
};

export const RWA_IMPORT_TEMPLATE: RwaImportFile = {
  format: 'rwa-import',
  version: 1,
  knowledge_cards: [
    {
      title: '產品方向',
      body: '想做一個用講嘅記低想法嘅 app，本地優先。',
      updates: [
        {
          title: '改咗定位',
          body: '唔做雲筆記，改做語音 → 知識卡 merge。',
        },
      ],
    },
  ],
  thoughts: [
    { body: '呢個 feature 幾 work，可以再 polish 下', kind: 'thought' },
    { body: '聽日要寄信俾律師', kind: 'todo' },
  ],
  todos: [
    { body: '買牛奶', done: false, lane: 'misc' },
    { body: '交報告', done: true, day: '2026-08-01', done_day: '2026-08-01', lane: 'main' },
  ],
};

export function templateJson(): string {
  return `${JSON.stringify(RWA_IMPORT_TEMPLATE, null, 2)}\n`;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function asString(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/** 解析同校验；失敗 throw Error（中文訊息） */
export function parseRwaImport(raw: string): RwaImportFile {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('唔係有效 JSON，請跟 template 格式。');
  }
  if (!isPlainObject(data)) throw new Error('根物件要係 JSON object。');
  if (data.format !== RWA_IMPORT_FORMAT) {
    throw new Error(`format 要係 "${RWA_IMPORT_FORMAT}"（而家係 ${String(data.format)}）。`);
  }
  const version = Number(data.version);
  if (version !== RWA_IMPORT_VERSION) {
    throw new Error(`只支援 version ${RWA_IMPORT_VERSION}（而家係 ${String(data.version)}）。`);
  }

  const out: RwaImportFile = { format: RWA_IMPORT_FORMAT, version: RWA_IMPORT_VERSION };

  if (data.knowledge_cards !== undefined) {
    if (!Array.isArray(data.knowledge_cards)) throw new Error('knowledge_cards 要係陣列。');
    out.knowledge_cards = data.knowledge_cards.map((c, i) => {
      if (!isPlainObject(c)) throw new Error(`knowledge_cards[${i}] 格式錯。`);
      const title = asString(c.title);
      if (!title) throw new Error(`knowledge_cards[${i}].title 必填。`);
      const card: RwaImportCard = { title, body: asString(c.body) ?? '' };
      if (c.updates !== undefined) {
        if (!Array.isArray(c.updates)) throw new Error(`knowledge_cards[${i}].updates 要係陣列。`);
        card.updates = c.updates.map((u, j) => {
          if (!isPlainObject(u)) throw new Error(`knowledge_cards[${i}].updates[${j}] 格式錯。`);
          const ut = asString(u.title);
          if (!ut) throw new Error(`knowledge_cards[${i}].updates[${j}].title 必填。`);
          return { title: ut, body: asString(u.body) ?? '' };
        });
      }
      return card;
    });
  }

  if (data.thoughts !== undefined) {
    if (!Array.isArray(data.thoughts)) throw new Error('thoughts 要係陣列。');
    out.thoughts = data.thoughts.map((t, i) => {
      if (!isPlainObject(t)) throw new Error(`thoughts[${i}] 格式錯。`);
      const body = asString(t.body);
      if (!body) throw new Error(`thoughts[${i}].body 必填。`);
      const kind = t.kind === 'todo' ? 'todo' : 'thought';
      return { body, kind };
    });
  }

  if (data.todos !== undefined) {
    if (!Array.isArray(data.todos)) throw new Error('todos 要係陣列。');
    out.todos = data.todos.map((t, i) => {
      if (!isPlainObject(t)) throw new Error(`todos[${i}] 格式錯。`);
      const body = asString(t.body);
      if (!body) throw new Error(`todos[${i}].body 必填。`);
      const day = asString(t.day) ?? undefined;
      const done_day = asString(t.done_day) ?? undefined;
      if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
        throw new Error(`todos[${i}].day 要係 YYYY-MM-DD。`);
      }
      if (done_day && !/^\d{4}-\d{2}-\d{2}$/.test(done_day)) {
        throw new Error(`todos[${i}].done_day 要係 YYYY-MM-DD。`);
      }
      return {
        body,
        done: Boolean(t.done),
        day,
        done_day,
        lane:
          t.lane === 'main' || t.lane === 'side' || t.lane === 'misc' ? t.lane : undefined,
      };
    });
  }

  const n =
    (out.knowledge_cards?.length ?? 0) +
    (out.thoughts?.length ?? 0) +
    (out.todos?.length ?? 0);
  if (n === 0) throw new Error('檔案冇任何 knowledge_cards／thoughts／todos。');

  return out;
}

/** 寫入本地 SQLite（追加，唔會清走現有資料） */
export async function applyRwaImport(file: RwaImportFile): Promise<ImportResult> {
  let cards = 0;
  let thoughts = 0;
  let todos = 0;

  for (const c of file.knowledge_cards ?? []) {
    const id = await createIdea({ title: c.title, body: c.body ?? '' });
    for (const u of c.updates ?? []) {
      await addUpdate({ idea_id: id, title: u.title, body: u.body ?? '' });
    }
    cards += 1;
  }

  for (const t of file.thoughts ?? []) {
    await addToInbox({
      title: '',
      body: t.body,
      kind: t.kind ?? 'thought',
      edited_by_user: true,
    });
    thoughts += 1;
  }

  const today = toLocalDate();
  for (const t of file.todos ?? []) {
    const id = await createTodo({
      body: t.body,
      day: t.day ?? today,
      lane: t.lane ?? 'misc',
    });
    if (t.done) {
      await setTodoDone(id, true, t.done_day ?? t.day ?? today);
    }
    todos += 1;
  }

  return { cards, thoughts, todos };
}

export function summarizeImport(r: ImportResult): string {
  const parts: string[] = [];
  if (r.cards) parts.push(`${r.cards} 張知識卡`);
  if (r.thoughts) parts.push(`${r.thoughts} 個想法`);
  if (r.todos) parts.push(`${r.todos} 件待辦`);
  return parts.join('、') || '冇匯入到嘢';
}
