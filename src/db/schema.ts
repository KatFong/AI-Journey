import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';

import { toLocalDate } from '@/lib/date';

/**
 * 本地 SQLite 係 source of truth（offline-first）。
 * 對應 PRD §7 資料模型。Supabase 同步喺 W6 加，屆時每張表加 synced_at。
 *
 * Web 上必須用 openDatabaseAsync —— openDatabaseSync 靠 busy-loop，
 * WASM/worker 初始化會 Sync operation timeout。
 * 連線放喺 globalThis，避免 Fast Refresh 重置模組狀態後重複開 OPFS handle。
 */

const GLOBAL_KEY = '__rwa_sqlite_state__';

type DbState = {
  db: SQLite.SQLiteDatabase | null;
  init: Promise<SQLite.SQLiteDatabase> | null;
};

const g = globalThis as typeof globalThis & { [GLOBAL_KEY]?: DbState };
function state(): DbState {
  if (!g[GLOBAL_KEY]) g[GLOBAL_KEY] = { db: null, init: null };
  return g[GLOBAL_KEY]!;
}

export const db = new Proxy({} as SQLite.SQLiteDatabase, {
  get(_target, prop) {
    const current = state().db;
    if (!current) {
      throw new Error('Database not ready. Wait for initDb() before querying.');
    }
    const value = Reflect.get(current, prop, current);
    return typeof value === 'function' ? value.bind(current) : value;
  },
});

async function openFresh(): Promise<SQLite.SQLiteDatabase> {
  return SQLite.openDatabaseAsync('rwa.db');
}

async function openWithRecovery(): Promise<SQLite.SQLiteDatabase> {
  try {
    return await openFresh();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // 先前 sync open / HMR 可能留低僵屍 OPFS Access Handle
    if (!msg.includes('NoModificationAllowedError') && !msg.includes('Access Handle')) {
      throw e;
    }
    try {
      await SQLite.deleteDatabaseAsync('rwa.db');
    } catch {
      // ignore — 檔案可能本來就開唔到
    }
    return openFresh();
  }
}

export async function initDb(): Promise<SQLite.SQLiteDatabase> {
  const s = state();
  if (s.db) {
    // HMR／已開庫都要再跑一次 —— 否則新加嘅 column 唔會補上
    await migrate();
    return s.db;
  }
  if (s.init) return s.init;

  s.init = (async () => {
    const database = await openWithRecovery();
    s.db = database;
    await migrate();
    return database;
  })();

  try {
    return await s.init;
  } catch (e) {
    s.init = null;
    s.db = null;
    throw e;
  }
}

export async function migrate() {
  // WAL 喺 web/OPFS 唔穩；native 先用 WAL
  const journal = Platform.OS === 'web' ? 'DELETE' : 'WAL';

  await db.execAsync(`
    PRAGMA journal_mode = ${journal};
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS ideas (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      color_tag TEXT NOT NULL DEFAULT 'default',
      audio_path TEXT,
      audio_ms INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_activity_at TEXT NOT NULL,
      -- 支援首頁 feed 嘅「溫故知新」：睇過嘅卡短期唔會再浮返出嚟（PRD §5.1）
      last_seen_at TEXT
    );

    CREATE TABLE IF NOT EXISTS updates (
      id TEXT PRIMARY KEY NOT NULL,
      idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      source_fragment_id TEXT,
      state TEXT NOT NULL DEFAULT 'unread',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_updates_idea ON updates(idea_id);

    CREATE TABLE IF NOT EXISTS captures (
      id TEXT PRIMARY KEY NOT NULL,
      mode TEXT NOT NULL,
      audio_path TEXT,
      duration_ms INTEGER,
      transcript_raw TEXT,
      transcript_cleaned TEXT,
      asr_provider TEXT,
      state TEXT NOT NULL DEFAULT 'draft',
      created_at TEXT NOT NULL
    );

    -- 紀錄區（PRD §5.4）：state='inbox' 嘅 fragment 就係未 Push 嘅想法，跨 session 保留
    CREATE TABLE IF NOT EXISTS fragments (
      id TEXT PRIMARY KEY NOT NULL,
      capture_id TEXT REFERENCES captures(id) ON DELETE SET NULL,
      order_index INTEGER NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'thought',
      edited_by_user INTEGER NOT NULL DEFAULT 0,
      audio_path TEXT,
      audio_ms INTEGER,
      state TEXT NOT NULL DEFAULT 'inbox',
      created_at TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_fragments_state ON fragments(state, order_index);

    -- 抽卡 review 嘅每個決定都寫低：user_overrode 率 = AI 準唔準嘅直接量度（PRD §7）
    CREATE TABLE IF NOT EXISTS merge_decisions (
      id TEXT PRIMARY KEY NOT NULL,
      fragment_id TEXT NOT NULL,
      suggested_action TEXT NOT NULL,
      suggested_target_id TEXT,
      confidence REAL NOT NULL,
      final_action TEXT NOT NULL,
      final_target_id TEXT,
      user_overrode INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- 首頁「按日」視圖靠呢張表（PRD §5.1 / §7）
    CREATE TABLE IF NOT EXISTS idea_day_activity (
      idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
      local_date TEXT NOT NULL,
      kind TEXT NOT NULL,
      PRIMARY KEY (idea_id, local_date)
    );
    CREATE INDEX IF NOT EXISTS idx_activity_date ON idea_day_activity(local_date);

    CREATE TABLE IF NOT EXISTS kv (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS idea_revisions (
      id TEXT PRIMARY KEY NOT NULL,
      idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- 待辦：Push 分析出嚟嘅 to-do（同知識卡分開）
    CREATE TABLE IF NOT EXISTS todos (
      id TEXT PRIMARY KEY NOT NULL,
      body TEXT NOT NULL,
      done INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      source_fragment_id TEXT,
      day TEXT,
      done_day TEXT,
      lane TEXT DEFAULT 'misc',
      parent_id TEXT,
      deadline TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // 舊庫升級：用 PRAGMA 檢查，唔好靠 try/catch（HMR 時 CREATE IF NOT EXISTS 唔會改舊表）
  await ensureFragmentKindColumn();
  await ensureTodoSortOrderColumn();
  await ensureTodoDayColumns();
  await ensureTodoLaneColumns();
  await ensureTodoDeadlineColumn();
}

/**
 * 補 fragments.kind —— 公開畀 repo 喺寫入前再 call 一次，
 * 因為 RootLayout 只 init 一次，HMR 換咗 INSERT 語句都唔會重跑 migrate。
 */
let fragmentKindReady = false;

export async function ensureFragmentKindColumn() {
  if (fragmentKindReady) return;
  const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(fragments)`);
  if (!cols.some((c) => c.name === 'kind')) {
    // 唔用 NOT NULL：舊 SQLite / expo-sqlite 對 ADD COLUMN NOT NULL 偶發唔穩
    await db.runAsync(`ALTER TABLE fragments ADD COLUMN kind TEXT DEFAULT 'thought'`);
    await db.runAsync(`UPDATE fragments SET kind = 'thought' WHERE kind IS NULL`);
  }
  fragmentKindReady = true;
}

/** 待辦排序欄 —— 舊庫可能冇 */
let todoSortReady = false;

export async function ensureTodoSortOrderColumn() {
  if (todoSortReady) return;
  const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(todos)`);
  if (!cols.some((c) => c.name === 'sort_order')) {
    await db.runAsync(`ALTER TABLE todos ADD COLUMN sort_order INTEGER DEFAULT 0`);
    // 用 created_at 填初始次序（舊→新 = 細→大，新加嘅排後面）
    const rows = await db.getAllAsync<{ id: string }>(
      `SELECT id FROM todos ORDER BY created_at ASC`,
    );
    for (let i = 0; i < rows.length; i++) {
      await db.runAsync(`UPDATE todos SET sort_order = ? WHERE id = ?`, [i + 1, rows[i].id]);
    }
  }
  todoSortReady = true;
}

/**
 * 待辦按日：day = 未完成所屬日；done_day = 完成當日。
 * 未完成跨日會 rollover 去今日。
 */
let todoDayReady = false;

export async function ensureTodoDayColumns() {
  if (todoDayReady) return;
  await ensureTodoSortOrderColumn();
  const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(todos)`);
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('day')) {
    await db.runAsync(`ALTER TABLE todos ADD COLUMN day TEXT`);
  }
  if (!names.has('done_day')) {
    await db.runAsync(`ALTER TABLE todos ADD COLUMN done_day TEXT`);
  }
  // 舊資料補 day／done_day（用本地日）
  const rows = await db.getAllAsync<{
    id: string;
    done: number;
    day: string | null;
    done_day: string | null;
    created_at: string;
    updated_at: string;
  }>(`SELECT id, done, day, done_day, created_at, updated_at FROM todos`);
  for (const r of rows) {
    if (r.done === 1) {
      const doneDay = r.done_day || toLocalDate(new Date(r.updated_at));
      const day = r.day || doneDay;
      if (!r.done_day || !r.day) {
        await db.runAsync(`UPDATE todos SET day = ?, done_day = ? WHERE id = ?`, [
          day,
          doneDay,
          r.id,
        ]);
      }
    } else if (!r.day) {
      await db.runAsync(`UPDATE todos SET day = ? WHERE id = ?`, [
        toLocalDate(new Date(r.created_at)),
        r.id,
      ]);
    }
  }
  todoDayReady = true;
}

/**
 * 主線／支線／雜項 + 子任務（parent_id）。
 * lane: main | side | misc；只有主線根任務可以有 sub-task。
 */
let todoLaneReady = false;

export async function ensureTodoLaneColumns() {
  if (todoLaneReady) return;
  await ensureTodoDayColumns();
  const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(todos)`);
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('lane')) {
    await db.runAsync(`ALTER TABLE todos ADD COLUMN lane TEXT DEFAULT 'misc'`);
    await db.runAsync(`UPDATE todos SET lane = 'misc' WHERE lane IS NULL OR lane = ''`);
  }
  if (!names.has('parent_id')) {
    await db.runAsync(`ALTER TABLE todos ADD COLUMN parent_id TEXT`);
  }
  todoLaneReady = true;
}

/** 待辦截止日（YYYY-MM-DD）；可空 */
let todoDeadlineReady = false;

export async function ensureTodoDeadlineColumn() {
  if (todoDeadlineReady) return;
  await ensureTodoLaneColumns();
  const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(todos)`);
  if (!cols.some((c) => c.name === 'deadline')) {
    await db.runAsync(`ALTER TABLE todos ADD COLUMN deadline TEXT`);
  }
  todoDeadlineReady = true;
}

export function nowISO() {
  return new Date().toISOString();
}

let counter = 0;
/** 唔用 uuid 套件 — 本地單機夠用，之後接雲端再換 uuid v7。 */
export function newId(prefix = 'i'): string {
  counter += 1;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.floor(
    Math.random() * 1e6,
  ).toString(36)}`;
}
