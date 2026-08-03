import { toLocalDate, type LocalDate } from '@/lib/date';
import { db, newId, nowISO } from './schema';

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

function attachUpdates(ideas: Idea[]): IdeaWithUpdates[] {
  if (ideas.length === 0) return [];
  const ids = ideas.map((i) => `'${i.id}'`).join(',');
  const rows = db.getAllSync<Update>(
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
export function listFeed(sessionSeed: number, now = Date.now()): FeedItem[] {
  const ideas = db.getAllSync<Idea>(`SELECT * FROM ideas WHERE status = 'active'`);
  const withUpdates = attachUpdates(ideas);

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
export function markSeen(ideaId: string) {
  db.runSync(`UPDATE ideas SET last_seen_at = ? WHERE id = ?`, [nowISO(), ideaId]);
}

/** Profile：某一日有活動嘅卡（日記式視圖） */
export function listIdeasForDate(date: LocalDate): IdeaWithUpdates[] {
  const ideas = db.getAllSync<Idea>(
    `SELECT i.* FROM ideas i
     JOIN idea_day_activity a ON a.idea_id = i.id
     WHERE a.local_date = ? AND i.status = 'active'
     ORDER BY i.last_activity_at DESC`,
    [date],
  );
  return attachUpdates(ideas);
}

/** 想法 tab：全部卡，可搜尋 */
export function listAllIdeas(query = ''): IdeaWithUpdates[] {
  const q = query.trim();
  const ideas = q
    ? db.getAllSync<Idea>(
        `SELECT DISTINCT i.* FROM ideas i
         LEFT JOIN updates u ON u.idea_id = i.id
         WHERE i.status = 'active'
           AND (i.title LIKE ? OR i.body LIKE ? OR u.title LIKE ? OR u.body LIKE ?)
         ORDER BY i.last_activity_at DESC`,
        [`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`],
      )
    : db.getAllSync<Idea>(
        `SELECT * FROM ideas WHERE status = 'active' ORDER BY last_activity_at DESC`,
      );
  return attachUpdates(ideas);
}

export function getIdea(id: string): IdeaWithUpdates | null {
  const idea = db.getFirstSync<Idea>(`SELECT * FROM ideas WHERE id = ?`, [id]);
  if (!idea) return null;
  const updates = db.getAllSync<Update>(
    `SELECT * FROM updates WHERE idea_id = ? ORDER BY created_at DESC`,
    [id],
  );
  return { ...idea, updates };
}

/** 日曆 tab：邊幾日有記錄 */
export function datesWithActivity(fromDate: LocalDate, toDate: LocalDate): Set<LocalDate> {
  const rows = db.getAllSync<{ local_date: string }>(
    `SELECT DISTINCT local_date FROM idea_day_activity
     WHERE local_date BETWEEN ? AND ?`,
    [fromDate, toDate],
  );
  return new Set(rows.map((r) => r.local_date));
}

export function unreadCount(): number {
  return (
    db.getFirstSync<{ n: number }>(`SELECT COUNT(*) AS n FROM updates WHERE state = 'unread'`)?.n ??
    0
  );
}

/* ---------------------------------- 寫 ---------------------------------- */

function touch(ideaId: string, kind: 'created' | 'updated', at = nowISO()) {
  db.runSync(`UPDATE ideas SET last_activity_at = ?, updated_at = ? WHERE id = ?`, [
    at,
    at,
    ideaId,
  ]);
  db.runSync(
    `INSERT INTO idea_day_activity (idea_id, local_date, kind) VALUES (?, ?, ?)
     ON CONFLICT(idea_id, local_date) DO NOTHING`,
    [ideaId, toLocalDate(new Date(at)), kind],
  );
}

export function createIdea(input: {
  title: string;
  body?: string;
  audio_path?: string | null;
  audio_ms?: number | null;
}): string {
  const id = newId('idea');
  const at = nowISO();
  db.runSync(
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
  touch(id, 'created', at);
  return id;
}

export function updateIdea(id: string, patch: Partial<Pick<Idea, 'title' | 'body'>>) {
  const prev = db.getFirstSync<Idea>(`SELECT * FROM ideas WHERE id = ?`, [id]);
  if (!prev) return;
  if (patch.body !== undefined && patch.body !== prev.body) {
    db.runSync(
      `INSERT INTO idea_revisions (id, idea_id, body, reason, created_at) VALUES (?, ?, ?, ?, ?)`,
      [newId('rev'), id, prev.body, 'user_edit', nowISO()],
    );
  }
  db.runSync(`UPDATE ideas SET title = ?, body = ?, updated_at = ? WHERE id = ?`, [
    patch.title ?? prev.title,
    patch.body ?? prev.body,
    nowISO(),
    id,
  ]);
}

export function archiveIdea(id: string) {
  db.runSync(`UPDATE ideas SET status = 'archived', updated_at = ? WHERE id = ?`, [nowISO(), id]);
}

export function deleteIdea(id: string) {
  db.runSync(`DELETE FROM ideas WHERE id = ?`, [id]);
}

export function addUpdate(input: {
  idea_id: string;
  title: string;
  body?: string;
  source_fragment_id?: string | null;
}): string {
  const id = newId('upd');
  const at = nowISO();
  db.runSync(
    `INSERT INTO updates (id, idea_id, title, body, source_fragment_id, state, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'unread', ?, ?)`,
    [id, input.idea_id, input.title, input.body ?? '', input.source_fragment_id ?? null, at, at],
  );
  touch(input.idea_id, 'updated', at);
  return id;
}

/**
 * v0.3 定案：溶合＝直接改寫 Idea 卡面 body，同時寫一條 change log。
 * 三件事喺同一個 transaction 入面做（PRD §5.5）。
 */
export function mergeIntoIdea(input: {
  idea_id: string;
  merged_body: string;
  changelog_title: string;
  changelog_body: string;
  source_fragment_id?: string | null;
}) {
  db.withTransactionSync(() => {
    const prev = db.getFirstSync<Idea>(`SELECT * FROM ideas WHERE id = ?`, [input.idea_id]);
    if (!prev) return;
    const at = nowISO();

    // 1. 存低改寫前嘅 body，可回溯
    db.runSync(
      `INSERT INTO idea_revisions (id, idea_id, body, reason, created_at) VALUES (?, ?, ?, ?, ?)`,
      [newId('rev'), input.idea_id, prev.body, 'merge', at],
    );

    // 2. 改寫卡面
    db.runSync(`UPDATE ideas SET body = ?, updated_at = ? WHERE id = ?`, [
      input.merged_body,
      at,
      input.idea_id,
    ]);

    // 3. 寫 change log
    db.runSync(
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

    touch(input.idea_id, 'updated', at);
  });
}

export function editUpdate(id: string, patch: Partial<Pick<Update, 'title' | 'body'>>) {
  const prev = db.getFirstSync<Update>(`SELECT * FROM updates WHERE id = ?`, [id]);
  if (!prev) return;
  db.runSync(`UPDATE updates SET title = ?, body = ?, updated_at = ? WHERE id = ?`, [
    patch.title ?? prev.title,
    patch.body ?? prev.body,
    nowISO(),
    id,
  ]);
}

export function markUpdateRead(id: string) {
  db.runSync(`UPDATE updates SET state = 'read' WHERE id = ? AND state = 'unread'`, [id]);
}

export function deleteUpdate(id: string) {
  db.runSync(`DELETE FROM updates WHERE id = ?`, [id]);
}

/** Update Card popup 嘅「搬去第二張卡」 */
export function moveUpdate(id: string, toIdeaId: string) {
  db.runSync(`UPDATE updates SET idea_id = ?, updated_at = ? WHERE id = ?`, [
    toIdeaId,
    nowISO(),
    id,
  ]);
  touch(toIdeaId, 'updated');
}

/** Update Card popup 嘅「獨立成一張新卡」 */
export function promoteUpdate(id: string): string | null {
  const u = db.getFirstSync<Update>(`SELECT * FROM updates WHERE id = ?`, [id]);
  if (!u) return null;
  const ideaId = createIdea({ title: u.title, body: u.body });
  db.runSync(`DELETE FROM updates WHERE id = ?`, [id]);
  return ideaId;
}

/* ------------------------------ 設定 ------------------------------ */

export function getFlag(key: string): boolean {
  return db.getFirstSync<{ value: string }>(`SELECT value FROM kv WHERE key = ?`, [key])?.value === '1';
}

export function setFlag(key: string, value: boolean) {
  db.runSync(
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
  edited_by_user: number;
  audio_path: string | null;
  audio_ms: number | null;
  state: 'inbox' | 'pushed' | 'discarded';
  created_at: string;
};

/** 一次 Push 最多帶幾多個入抽卡流程（PRD §5.5 溢出規則） */
export const PUSH_BATCH_LIMIT = 7;

/** 紀錄區：所有未 Push 嘅想法，跨 session 保留 */
export function listInbox(): FragmentRow[] {
  return db.getAllSync<FragmentRow>(
    `SELECT * FROM fragments WHERE state = 'inbox' ORDER BY order_index ASC`,
  );
}

export function inboxCount(): number {
  return (
    db.getFirstSync<{ n: number }>(`SELECT COUNT(*) AS n FROM fragments WHERE state = 'inbox'`)?.n ??
    0
  );
}

function nextOrderIndex(): number {
  return (
    (db.getFirstSync<{ m: number | null }>(`SELECT MAX(order_index) AS m FROM fragments`)?.m ?? 0) +
    1
  );
}

export function addToInbox(input: {
  title: string;
  body: string;
  capture_id?: string | null;
  audio_path?: string | null;
  audio_ms?: number | null;
  edited_by_user?: boolean;
}): string {
  const id = newId('frg');
  db.runSync(
    `INSERT INTO fragments
       (id, capture_id, order_index, title, body, edited_by_user, audio_path, audio_ms, state, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'inbox', ?)`,
    [
      id,
      input.capture_id ?? null,
      nextOrderIndex(),
      input.title,
      input.body,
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
export function replaceFragmentWithParts(
  placeholderId: string,
  parts: { title: string; body: string }[],
) {
  const prev = db.getFirstSync<FragmentRow>(`SELECT * FROM fragments WHERE id = ?`, [
    placeholderId,
  ]);
  if (!prev || parts.length === 0) return;

  db.withTransactionSync(() => {
    // 第一個 part 沿用原本嗰行（保住排序位同錄音附件）
    db.runSync(`UPDATE fragments SET title = ?, body = ? WHERE id = ?`, [
      parts[0].title,
      parts[0].body,
      placeholderId,
    ]);
    // 其餘插喺佢後面
    parts.slice(1).forEach((p, i) => {
      db.runSync(
        `INSERT INTO fragments
           (id, capture_id, order_index, title, body, edited_by_user, audio_path, audio_ms, state, created_at)
         VALUES (?, ?, ?, ?, ?, 0, NULL, NULL, 'inbox', ?)`,
        [
          newId('frg'),
          prev.capture_id,
          prev.order_index + i + 1,
          p.title,
          p.body,
          nowISO(),
        ],
      );
    });
  });
}

export function editFragment(id: string, patch: { title?: string; body?: string }) {
  const prev = db.getFirstSync<FragmentRow>(`SELECT * FROM fragments WHERE id = ?`, [id]);
  if (!prev) return;
  db.runSync(`UPDATE fragments SET title = ?, body = ?, edited_by_user = 1 WHERE id = ?`, [
    patch.title ?? prev.title,
    patch.body ?? prev.body,
    id,
  ]);
}

export function deleteFragment(id: string) {
  db.runSync(`DELETE FROM fragments WHERE id = ?`, [id]);
}

/** 抽卡確認咗先標記 pushed；Cancel 嘅唔郁，自然留喺 inbox（PRD §5.5） */
export function markFragmentPushed(id: string) {
  db.runSync(`UPDATE fragments SET state = 'pushed' WHERE id = ?`, [id]);
}

export function reorderInbox(orderedIds: string[]) {
  db.withTransactionSync(() => {
    orderedIds.forEach((id, i) => {
      db.runSync(`UPDATE fragments SET order_index = ? WHERE id = ?`, [i + 1, id]);
    });
  });
}

/* ------------------------------ Capture ------------------------------ */

export function createCapture(mode: 'voice' | 'text'): string {
  const id = newId('cap');
  db.runSync(`INSERT INTO captures (id, mode, state, created_at) VALUES (?, ?, 'draft', ?)`, [
    id,
    mode,
    nowISO(),
  ]);
  return id;
}

export function saveCaptureTranscript(
  id: string,
  input: {
    transcript_raw: string;
    duration_ms: number;
    audio_path: string | null;
    asr_provider: string;
  },
) {
  db.runSync(
    `UPDATE captures SET transcript_raw = ?, duration_ms = ?, audio_path = ?,
                         asr_provider = ?, state = 'analyzed' WHERE id = ?`,
    [input.transcript_raw, input.duration_ms, input.audio_path, input.asr_provider, id],
  );
}

export function markCapturePushed(id: string) {
  db.runSync(`UPDATE captures SET state = 'pushed' WHERE id = ?`, [id]);
}

export function recordDecision(input: {
  fragment_id: string;
  suggested_action: string;
  suggested_target_id: string | null;
  confidence: number;
  final_action: string;
  final_target_id: string | null;
}) {
  db.runSync(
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
export function exportCapturesJson(): string {
  const rows = db.getAllSync<{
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
export function overrideRate(): { total: number; overrode: number } {
  const r = db.getFirstSync<{ total: number; overrode: number }>(
    `SELECT COUNT(*) AS total, COALESCE(SUM(user_overrode), 0) AS overrode FROM merge_decisions`,
  );
  return r ?? { total: 0, overrode: 0 };
}
