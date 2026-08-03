import { toLocalDate, type LocalDate } from '@/lib/date';
import { db, ensureFragmentKindColumn, ensureTodoSortOrderColumn, newId, nowISO } from './schema';



export type Idea = {
  id: string;
  title: string;
  body: string;
  status: 'active' | 'archived';
  color_tag: string;
  audio_path: string | null;
  audio_ms: number | null;
  created_at: string;
  updated_at: string;
  last_activity_at: string;
  last_seen_at: string | null;
};

export type Update = {
  id: string;
  idea_id: string;
  title: string;
  body: string;
  source_fragment_id: string | null;
  state: 'unread' | 'read' | 'folded';
  created_at: string;
  updated_at: string;
};

export type IdeaWithUpdates = Idea & { updates: Update[] };

/* ---------------------------------- 讀 ---------------------------------- */

async function attachUpdates(ideas: Idea[]): Promise<IdeaWithUpdates[]> {
  if (ideas.length === 0) return [];
  const ids = ideas.map((i) => `'${i.id}'`).join(',');
  const rows = await db.getAllAsync<Update>(
    `SELECT * FROM updates WHERE idea_id IN (${ids}) AND state != 'folded'
     ORDER BY created_at DESC`,
  );
  const byIdea = new Map<string, Update[]>();
  for (const r of rows) {
    const list = byIdea.get(r.idea_id) ?? [];
    list.push(r);
    byIdea.set(r.idea_id, list);
  }
  return ideas.map((i) => ({ ...i, updates: byIdea.get(i.id) ?? [] }));
}

/* --------------------------- 首頁 Feed 排序 --------------------------- */

export type FeedItem = IdeaWithUpdates & {
  /** 係咪「溫故知新」重新浮上嚟嘅舊卡（決定要唔要顯示 ⟳ 標籤） */
  resurfaced: boolean;
  score: number;
};

/** 穩定嘅偽隨機：同一個 (id, seed) 永遠出同一個值 → session 內捲動唔會跳位 */
function seededRandom(id: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < id.length; i++) {
    h = (h ^ id.charCodeAt(i)) >>> 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % 100000) / 100000;
}

const DAY = 86400000;

/**
 * Threads 式 feed（PRD §5.1）：新鮮 + 溫故知新 + 每次入嚟次序唔同。
 * score = freshness + resurface + jitter
 */
export async function listFeed(sessionSeed: number, now = Date.now()): Promise<FeedItem[]> {
  const ideas = await db.getAllAsync<Idea>(`SELECT * FROM ideas WHERE status = 'active'`);
  const withUpdates = await attachUpdates(ideas);

  const scored = withUpdates.map((i) => {
    const daysSinceActivity = (now - new Date(i.last_activity_at).getTime()) / DAY;
    const daysSinceSeen = i.last_seen_at ? (now - new Date(i.last_seen_at).getTime()) / DAY : 999;

    const freshness = 3.0 / (1 + daysSinceActivity);
    let resurface = 0;
    if (daysSinceSeen > 14 && daysSinceActivity > 14) resurface = 1.2;
    else if (daysSinceSeen > 7) resurface = 0.6;

    const jitter = seededRandom(i.id, sessionSeed) * 0.5;

    return {
      ...i,
      resurfaced: resurface > 0 && daysSinceActivity > 14,
      score: freshness + resurface + jitter,
    };
  });

  return scored.sort((a, b) => b.score - a.score);
}

/** 卡片喺 feed 出現過 → 短期內唔好再浮返出嚟 */
export async function markSeen(ideaId: string) {
  await db.runAsync(`UPDATE ideas SET last_seen_at = ? WHERE id = ?`, [nowISO(), ideaId]);
}

/** Profile：某一日有活動嘅卡（日記式視圖）—— 知識卡維度，少用 */
export async function listIdeasForDate(date: LocalDate): Promise<IdeaWithUpdates[]> {
  const ideas = await db.getAllAsync<Idea>(
    `SELECT i.* FROM ideas i
     JOIN idea_day_activity a ON a.idea_id = i.id
     WHERE a.local_date = ? AND i.status = 'active'
     ORDER BY i.last_activity_at DESC`,
    [date],
  );
  return await attachUpdates(ideas);
}

/**
 * 「我」timeline：當日嘅**想法**（update commit ／ 當日新建嘅知識卡）。
 * 每條帶所屬**知識卡** title，UI 用知識卡 title 包住想法。
 */
export type ThoughtEntry = {
  id: string;
  /** update＝併入／改動；created＝當日新開知識卡 */
  kind: 'update' | 'created';
  title: string;
  body: string;
  created_at: string;
  idea_id: string;
  /** 知識卡 title —— 包住呢個想法 */
  knowledge_title: string;
};

export async function listThoughtsForDate(date: LocalDate): Promise<ThoughtEntry[]> {
  const [updates, createdIdeas] = await Promise.all([
    db.getAllAsync<Update & { knowledge_title: string }>(
      `SELECT u.*, i.title AS knowledge_title
       FROM updates u
       JOIN ideas i ON i.id = u.idea_id
       WHERE i.status = 'active' AND u.state != 'folded'
       ORDER BY u.created_at DESC`,
    ),
    db.getAllAsync<Idea>(
      `SELECT * FROM ideas WHERE status = 'active' ORDER BY created_at DESC`,
    ),
  ]);

  const thoughts: ThoughtEntry[] = [];

  for (const u of updates) {
    if (toLocalDate(new Date(u.created_at)) !== date) continue;
    thoughts.push({
      id: u.id,
      kind: 'update',
      title: u.title,
      body: u.body,
      created_at: u.created_at,
      idea_id: u.idea_id,
      knowledge_title: u.knowledge_title,
    });
  }

  for (const i of createdIdeas) {
    if (toLocalDate(new Date(i.created_at)) !== date) continue;
    // 當日新建知識卡本身都係一條「想法」；包住佢嘅知識卡 title＝自己
    thoughts.push({
      id: `created:${i.id}`,
      kind: 'created',
      title: i.title,
      body: i.body,
      created_at: i.created_at,
      idea_id: i.id,
      knowledge_title: i.title,
    });
  }

  return thoughts.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
}

/** 想法 tab：全部卡，可搜尋 */
export async function listAllIdeas(query = ''): Promise<IdeaWithUpdates[]> {
  const q = query.trim();
  const ideas = q
    ? await db.getAllAsync<Idea>(
        `SELECT DISTINCT i.* FROM ideas i
         LEFT JOIN updates u ON u.idea_id = i.id
         WHERE i.status = 'active'
           AND (i.title LIKE ? OR i.body LIKE ? OR u.title LIKE ? OR u.body LIKE ?)
         ORDER BY i.last_activity_at DESC`,
        [`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`],
      )
    : await db.getAllAsync<Idea>(
        `SELECT * FROM ideas WHERE status = 'active' ORDER BY last_activity_at DESC`,
      );
  return await attachUpdates(ideas);
}

export async function getIdea(id: string): Promise<IdeaWithUpdates | null> {
  const idea = await db.getFirstAsync<Idea>(`SELECT * FROM ideas WHERE id = ?`, [id]);
  if (!idea) return null;
  const updates = await db.getAllAsync<Update>(
    `SELECT * FROM updates WHERE idea_id = ? ORDER BY created_at DESC`,
    [id],
  );
  return { ...idea, updates };
}

/** 日曆 tab：邊幾日有記錄 */
export async function datesWithActivity(fromDate: LocalDate, toDate: LocalDate): Promise<Set<LocalDate> > {
  const rows = await db.getAllAsync<{ local_date: string }>(
    `SELECT DISTINCT local_date FROM idea_day_activity
     WHERE local_date BETWEEN ? AND ?`,
    [fromDate, toDate],
  );
  return new Set(rows.map((r) => r.local_date));
}

export async function unreadCount(): Promise<number> {
  return (
    (await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM updates WHERE state = 'unread'`))
      ?.n ?? 0
  );
}

/* ---------------------------------- 寫 ---------------------------------- */

async function touch(ideaId: string, kind: 'created' | 'updated', at = nowISO()) {
  await db.runAsync(`UPDATE ideas SET last_activity_at = ?, updated_at = ? WHERE id = ?`, [
    at,
    at,
    ideaId,
  ]);
  await db.runAsync(
    `INSERT INTO idea_day_activity (idea_id, local_date, kind) VALUES (?, ?, ?)
     ON CONFLICT(idea_id, local_date) DO NOTHING`,
    [ideaId, toLocalDate(new Date(at)), kind],
  );
}

export async function createIdea(input: {
  title: string;
  body?: string;
  audio_path?: string | null;
  audio_ms?: number | null;
}): Promise<string> {
  const id = newId('idea');
  const at = nowISO();
  await db.runAsync(
    `INSERT INTO ideas (id, title, body, status, color_tag, audio_path, audio_ms,
                        created_at, updated_at, last_activity_at, last_seen_at)
     VALUES (?, ?, ?, 'active', 'default', ?, ?, ?, ?, ?, NULL)`,
    [
      id,
      input.title,
      input.body ?? '',
      input.audio_path ?? null,
      input.audio_ms ?? null,
      at,
      at,
      at,
    ],
  );
  await touch(id, 'created', at);
  return id;
}

export async function updateIdea(id: string, patch: Partial<Pick<Idea, 'title' | 'body'>>) {
  const prev = await db.getFirstAsync<Idea>(`SELECT * FROM ideas WHERE id = ?`, [id]);
  if (!prev) return;
  if (patch.body !== undefined && patch.body !== prev.body) {
    await db.runAsync(
      `INSERT INTO idea_revisions (id, idea_id, body, reason, created_at) VALUES (?, ?, ?, ?, ?)`,
      [newId('rev'), id, prev.body, 'user_edit', nowISO()],
    );
  }
  await db.runAsync(`UPDATE ideas SET title = ?, body = ?, updated_at = ? WHERE id = ?`, [
    patch.title ?? prev.title,
    patch.body ?? prev.body,
    nowISO(),
    id,
  ]);
}

export async function archiveIdea(id: string) {
  await db.runAsync(`UPDATE ideas SET status = 'archived', updated_at = ? WHERE id = ?`, [nowISO(), id]);
}

export async function deleteIdea(id: string) {
  await db.runAsync(`DELETE FROM ideas WHERE id = ?`, [id]);
}

export async function addUpdate(input: {
  idea_id: string;
  title: string;
  body?: string;
  source_fragment_id?: string | null;
}): Promise<string> {
  const id = newId('upd');
  const at = nowISO();
  await db.runAsync(
    `INSERT INTO updates (id, idea_id, title, body, source_fragment_id, state, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'unread', ?, ?)`,
    [id, input.idea_id, input.title, input.body ?? '', input.source_fragment_id ?? null, at, at],
  );
  await touch(input.idea_id, 'updated', at);
  return id;
}

/**
 * v0.3 定案：溶合＝直接改寫 Idea 卡面 body，同時寫一條 change log。
 * 三件事喺同一個 transaction 入面做（PRD §5.5）。
 */
export async function mergeIntoIdea(input: {
  idea_id: string;
  merged_body: string;
  changelog_title: string;
  changelog_body: string;
  source_fragment_id?: string | null;
}) {
  await db.withTransactionAsync(async () => {
    const prev = await db.getFirstAsync<Idea>(`SELECT * FROM ideas WHERE id = ?`, [input.idea_id]);
    if (!prev) return;
    const at = nowISO();

    // 1. 存低改寫前嘅 body，可回溯
    await db.runAsync(
      `INSERT INTO idea_revisions (id, idea_id, body, reason, created_at) VALUES (?, ?, ?, ?, ?)`,
      [newId('rev'), input.idea_id, prev.body, 'merge', at],
    );

    // 2. 改寫卡面
    await db.runAsync(`UPDATE ideas SET body = ?, updated_at = ? WHERE id = ?`, [
      input.merged_body,
      at,
      input.idea_id,
    ]);

    // 3. 寫 change log
    await db.runAsync(
      `INSERT INTO updates (id, idea_id, title, body, source_fragment_id, state, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'unread', ?, ?)`,
      [
        newId('upd'),
        input.idea_id,
        input.changelog_title,
        input.changelog_body,
        input.source_fragment_id ?? null,
        at,
        at,
      ],
    );

    await touch(input.idea_id, 'updated', at);
  });
}

export async function editUpdate(id: string, patch: Partial<Pick<Update, 'title' | 'body'>>) {
  const prev = await db.getFirstAsync<Update>(`SELECT * FROM updates WHERE id = ?`, [id]);
  if (!prev) return;
  await db.runAsync(`UPDATE updates SET title = ?, body = ?, updated_at = ? WHERE id = ?`, [
    patch.title ?? prev.title,
    patch.body ?? prev.body,
    nowISO(),
    id,
  ]);
}

export async function markUpdateRead(id: string) {
  await db.runAsync(`UPDATE updates SET state = 'read' WHERE id = ? AND state = 'unread'`, [id]);
}

export async function deleteUpdate(id: string) {
  await db.runAsync(`DELETE FROM updates WHERE id = ?`, [id]);
}

/** Update Card popup 嘅「搬去第二張卡」 */
export async function moveUpdate(id: string, toIdeaId: string) {
  await db.runAsync(`UPDATE updates SET idea_id = ?, updated_at = ? WHERE id = ?`, [
    toIdeaId,
    nowISO(),
    id,
  ]);
  await touch(toIdeaId, 'updated');
}

/** Update Card popup 嘅「獨立成一張新卡」 */
export async function promoteUpdate(id: string): Promise<string | null> {
  const u = await db.getFirstAsync<Update>(`SELECT * FROM updates WHERE id = ?`, [id]);
  if (!u) return null;
  const ideaId = await createIdea({ title: u.title, body: u.body });
  await db.runAsync(`DELETE FROM updates WHERE id = ?`, [id]);
  return ideaId;
}

/* ------------------------------ 設定 ------------------------------ */

export async function getFlag(key: string): Promise<boolean> {
  return (await db.getFirstAsync<{ value: string }>(`SELECT value FROM kv WHERE key = ?`, [key]))?.value === '1';
}

export async function setFlag(key: string, value: boolean) {
  await db.runAsync(
    `INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value ? '1' : '0'],
  );
}

/* ------------------------ 紀錄區 (Inbox) ------------------------ */

export type FragmentRow = {
  id: string;
  capture_id: string | null;
  order_index: number;
  title: string;
  body: string;
  /** thought = 想法；todo = 待辦（Push 時入 todos 表） */
  kind: 'thought' | 'todo';
  edited_by_user: number;
  audio_path: string | null;
  audio_ms: number | null;
  state: 'inbox' | 'pushed' | 'discarded';
  created_at: string;
};

/** 一次 Push 最多帶幾多個入抽卡流程（PRD §5.5 溢出規則） */
export const PUSH_BATCH_LIMIT = 7;

/** 紀錄區：所有未 Push 嘅想法，跨 session 保留 */
export async function listInbox(): Promise<FragmentRow[]> {
  await ensureFragmentKindColumn();
  return await db.getAllAsync<FragmentRow>(
    `SELECT * FROM fragments WHERE state = 'inbox' ORDER BY order_index ASC`,
  );
}

export async function inboxCount(): Promise<number> {
  return (
    (await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM fragments WHERE state = 'inbox'`))?.n ??
    0
  );
}

async function nextOrderIndex(): Promise<number> {
  return (
    ((await db.getFirstAsync<{ m: number | null }>(`SELECT MAX(order_index) AS m FROM fragments`))?.m ?? 0) +
    1
  );
}

export async function addToInbox(input: {
  title?: string;
  body: string;
  kind?: 'thought' | 'todo';
  capture_id?: string | null;
  audio_path?: string | null;
  audio_ms?: number | null;
  edited_by_user?: boolean;
}): Promise<string> {
  await ensureFragmentKindColumn();
  const id = newId('frg');
  await db.runAsync(
    `INSERT INTO fragments
       (id, capture_id, order_index, title, body, kind, edited_by_user, audio_path, audio_ms, state, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'inbox', ?)`,
    [
      id,
      input.capture_id ?? null,
      await nextOrderIndex(),
      input.title ?? '',
      input.body,
      input.kind ?? 'thought',
      input.edited_by_user ? 1 : 0,
      input.audio_path ?? null,
      input.audio_ms ?? null,
      nowISO(),
    ],
  );
  return id;
}

/**
 * Typeless 式即時感（PRD §5.4）：錄完即刻用原文開一個 fragment 畀用戶睇到，
 * AI 整理好之後先用整理版換走佢。用戶唔使對住 spinner 等。
 */
export async function replaceFragmentWithParts(
  placeholderId: string,
  parts: { title?: string; body: string; kind?: 'thought' | 'todo' }[],
) {
  await ensureFragmentKindColumn();
  const prev = await db.getFirstAsync<FragmentRow>(`SELECT * FROM fragments WHERE id = ?`, [
    placeholderId,
  ]);
  if (!prev || parts.length === 0) return;

  await db.withTransactionAsync(async () => {
    // 第一個 part 沿用原本嗰行（保住排序位同錄音附件）
    await db.runAsync(`UPDATE fragments SET title = ?, body = ?, kind = ? WHERE id = ?`, [
      parts[0].title ?? '',
      parts[0].body,
      parts[0].kind ?? 'thought',
      placeholderId,
    ]);
    // 其餘插喺佢後面
    for (let i = 0; i < parts.slice(1).length; i++) {
      const p = parts[i + 1];
      await db.runAsync(
        `INSERT INTO fragments
           (id, capture_id, order_index, title, body, kind, edited_by_user, audio_path, audio_ms, state, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, NULL, NULL, 'inbox', ?)`,
        [
          newId('frg'),
          prev.capture_id,
          prev.order_index + i + 1,
          p.title ?? '',
          p.body,
          p.kind ?? 'thought',
          nowISO(),
        ],
      );
    }
  });
}

export async function editFragment(id: string, patch: { title?: string; body?: string }) {
  const prev = await db.getFirstAsync<FragmentRow>(`SELECT * FROM fragments WHERE id = ?`, [id]);
  if (!prev) return;
  await db.runAsync(`UPDATE fragments SET title = ?, body = ?, edited_by_user = 1 WHERE id = ?`, [
    patch.title ?? prev.title,
    patch.body ?? prev.body,
    id,
  ]);
}

export async function deleteFragment(id: string) {
  await db.runAsync(`DELETE FROM fragments WHERE id = ?`, [id]);
}

/** 抽卡確認咗先標記 pushed；Cancel 嘅唔郁，自然留喺 inbox（PRD §5.5） */
export async function markFragmentPushed(id: string) {
  await db.runAsync(`UPDATE fragments SET state = 'pushed' WHERE id = ?`, [id]);
}

export type TodoRow = {
  id: string;
  body: string;
  done: number;
  sort_order: number;
  source_fragment_id: string | null;
  created_at: string;
  updated_at: string;
};

export async function createTodo(input: {
  body: string;
  source_fragment_id?: string | null;
}): Promise<string> {
  await ensureTodoSortOrderColumn();
  const id = newId('todo');
  const at = nowISO();
  const next =
    ((await db.getFirstAsync<{ m: number | null }>(
      `SELECT MAX(sort_order) AS m FROM todos WHERE done = 0`,
    ))?.m ?? 0) + 1;
  await db.runAsync(
    `INSERT INTO todos (id, body, done, sort_order, source_fragment_id, created_at, updated_at)
     VALUES (?, ?, 0, ?, ?, ?, ?)`,
    [id, input.body.trim(), next, input.source_fragment_id ?? null, at, at],
  );
  return id;
}

export async function listOpenTodos(): Promise<TodoRow[]> {
  await ensureTodoSortOrderColumn();
  return await db.getAllAsync<TodoRow>(
    `SELECT * FROM todos WHERE done = 0 ORDER BY sort_order ASC, created_at ASC`,
  );
}

/** 最近完成嘅（預設 20 條），畀「已完成」區用 */
export async function listDoneTodos(limit = 20): Promise<TodoRow[]> {
  await ensureTodoSortOrderColumn();
  return await db.getAllAsync<TodoRow>(
    `SELECT * FROM todos WHERE done = 1 ORDER BY updated_at DESC LIMIT ?`,
    [limit],
  );
}

export async function setTodoDone(id: string, done: boolean) {
  await ensureTodoSortOrderColumn();
  if (done) {
    await db.runAsync(`UPDATE todos SET done = 1, updated_at = ? WHERE id = ?`, [nowISO(), id]);
    return;
  }
  // 反剔：放返未完成列表尾
  const next =
    ((await db.getFirstAsync<{ m: number | null }>(
      `SELECT MAX(sort_order) AS m FROM todos WHERE done = 0`,
    ))?.m ?? 0) + 1;
  await db.runAsync(`UPDATE todos SET done = 0, sort_order = ?, updated_at = ? WHERE id = ?`, [
    next,
    nowISO(),
    id,
  ]);
}

export async function editTodo(id: string, body: string) {
  const trimmed = body.trim();
  if (!trimmed) {
    await deleteTodo(id);
    return;
  }
  await db.runAsync(`UPDATE todos SET body = ?, updated_at = ? WHERE id = ?`, [
    trimmed,
    nowISO(),
    id,
  ]);
}

export async function deleteTodo(id: string) {
  await db.runAsync(`DELETE FROM todos WHERE id = ?`, [id]);
}

/** 拖曳排序後寫返 sort_order */
export async function reorderTodos(orderedIds: string[]) {
  await ensureTodoSortOrderColumn();
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < orderedIds.length; i++) {
      await db.runAsync(`UPDATE todos SET sort_order = ?, updated_at = ? WHERE id = ?`, [
        i + 1,
        nowISO(),
        orderedIds[i],
      ]);
    }
  });
}

/** @deprecated 用 listOpenTodos / listDoneTodos */
export async function listTodos(includeDone = false) {
  if (includeDone) {
    return await db.getAllAsync<TodoRow>(`SELECT * FROM todos ORDER BY sort_order ASC`);
  }
  return listOpenTodos();
}

export async function reorderInbox(orderedIds: string[]) {
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < orderedIds.length; i++) {
      await db.runAsync(`UPDATE fragments SET order_index = ? WHERE id = ?`, [i + 1, orderedIds[i]]);
    }
  });
}

/* ------------------------------ Capture ------------------------------ */

export async function createCapture(mode: 'voice' | 'text'): Promise<string> {
  const id = newId('cap');
  await db.runAsync(`INSERT INTO captures (id, mode, state, created_at) VALUES (?, ?, 'draft', ?)`, [
    id,
    mode,
    nowISO(),
  ]);
  return id;
}

export async function saveCaptureTranscript(
  id: string,
  input: {
    transcript_raw: string;
    duration_ms: number;
    audio_path: string | null;
    asr_provider: string;
  },
) {
  // web worker 用 postMessage；Promise / 非 primitive 會直接炸
  const captureId = await Promise.resolve(id);
  if (typeof captureId !== 'string' || !captureId) {
    throw new Error(`saveCaptureTranscript: invalid id ${String(captureId)}`);
  }
  const audioPath =
    input.audio_path == null || typeof input.audio_path === 'string'
      ? input.audio_path
      : String(input.audio_path);

  await db.runAsync(
    `UPDATE captures SET transcript_raw = ?, duration_ms = ?, audio_path = ?,
                         asr_provider = ?, state = 'analyzed' WHERE id = ?`,
    [
      String(input.transcript_raw ?? ''),
      Number(input.duration_ms) || 0,
      audioPath,
      String(input.asr_provider ?? 'unknown'),
      captureId,
    ],
  );
}

export async function markCapturePushed(id: string) {
  await db.runAsync(`UPDATE captures SET state = 'pushed' WHERE id = ?`, [id]);
}

export async function recordDecision(input: {
  fragment_id: string;
  suggested_action: string;
  suggested_target_id: string | null;
  confidence: number;
  final_action: string;
  final_target_id: string | null;
}) {
  await db.runAsync(
    `INSERT INTO merge_decisions
       (id, fragment_id, suggested_action, suggested_target_id, confidence,
        final_action, final_target_id, user_overrode, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId('dec'),
      input.fragment_id,
      input.suggested_action,
      input.suggested_target_id,
      input.confidence,
      input.final_action,
      input.final_target_id,
      input.suggested_action !== input.final_action ||
      input.suggested_target_id !== input.final_target_id
        ? 1
        : 0,
      nowISO(),
    ],
  );
}

/**
 * W1 bake-off 用（PRD §6[B]）：匯出真實錄音嘅逐字稿，
 * 人手填返 `ref` 之後用 `node scripts/cer.mjs` 計 CER。
 */
export async function exportCapturesJson(): Promise<string> {
  const rows = await db.getAllAsync<{
    id: string;
    transcript_raw: string | null;
    duration_ms: number | null;
    asr_provider: string | null;
    created_at: string;
  }>(
    `SELECT id, transcript_raw, duration_ms, asr_provider, created_at
     FROM captures WHERE transcript_raw IS NOT NULL AND transcript_raw != ''
     ORDER BY created_at DESC`,
  );
  return JSON.stringify(
    rows.map((r) => ({ ...r, ref: '' })), // ref 留空，等你人手填正確版本
    null,
    2,
  );
}

/** dogfood 指標：override 率（PRD §11） */
export async function overrideRate(): Promise<{ total: number; overrode: number }> {
  const r = await db.getFirstAsync<{ total: number; overrode: number }>(
    `SELECT COUNT(*) AS total, COALESCE(SUM(user_overrode), 0) AS overrode FROM merge_decisions`,
  );
  return r ?? { total: 0, overrode: 0 };
}
