import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

import { db } from '@/db/schema';

/**
 * 雲端同步（PRD W6）。
 *
 * 設計取態：**本地 SQLite 永遠係 source of truth**，雲端只係備份同跨機。
 * 冇網、冇登入、冇設定 env，app 一樣完全用得 —— 同步失敗唔可以阻住任何嘢。
 *
 * 策略：last-write-wins，按 `updated_at` 比較。單人 app 唔會有真衝突，
 * 唔值得為 CRDT 加複雜度；如果之後要多人協作先再諗。
 */

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const syncConfigured = URL.length > 0 && KEY.length > 0;

export const supabase = syncConfigured
  ? createClient(URL, KEY, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;

/** 每張表：本地欄位 → 雲端。錄音檔唔喺呢度處理（見 uploadRecordings）。 */
const TABLES = [
  'ideas',
  'updates',
  'idea_day_activity',
  'fragments',
  'captures',
  'merge_decisions',
] as const;

async function lastSync(): Promise<string> {
  return (
    (await db.getFirstAsync<{ value: string }>(`SELECT value FROM kv WHERE key = 'last_sync_at'`))
      ?.value ?? '1970-01-01T00:00:00.000Z'
  );
}

async function setLastSync(at: string) {
  await db.runAsync(
    `INSERT INTO kv (key, value) VALUES ('last_sync_at', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [at],
  );
}

/** 推上雲：只推自上次同步之後改過嘅 row */
async function pushTable(table: string, since: string) {
  const timeCol = table === 'idea_day_activity' ? null : 'updated_at';
  const rows = timeCol
    ? await db.getAllAsync<Record<string, unknown>>(
        `SELECT * FROM ${table} WHERE COALESCE(${timeCol}, created_at) > ?`,
        [since],
      )
    : await db.getAllAsync<Record<string, unknown>>(`SELECT * FROM ${table}`);

  if (rows.length === 0) return;
  const { error } = await supabase!.from(table).upsert(rows, { defaultToNull: false });
  if (error) throw new Error(`push ${table}: ${error.message}`);
}

/** 拉落嚟：雲端有而本地舊嘅，覆蓋本地 */
async function pullTable(table: string, since: string) {
  const { data, error } = await supabase!.from(table).select('*').gt('synced_at', since);
  if (error) throw new Error(`pull ${table}: ${error.message}`);
  if (!data?.length) return;

  await db.withTransactionAsync(async () => {
    for (const row of data) {
      const cols = Object.keys(row).filter((c) => c !== 'user_id' && c !== 'synced_at');
      const placeholders = cols.map(() => '?').join(', ');
      await db.runAsync(
        `INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`,
        cols.map((c) => row[c] as never),
      );
    }
  });
}

export type SyncResult = { ok: boolean; message: string };

export async function syncNow(): Promise<SyncResult> {
  if (!supabase) return { ok: false, message: '未設定雲端同步' };

  const { data: session } = await supabase.auth.getSession();
  if (!session.session) return { ok: false, message: '未登入' };

  const since = await lastSync();
  const startedAt = new Date().toISOString();

  try {
    // 先 push 後 pull：本地改動優先，避免啱啱寫低嘅嘢畀雲端舊版蓋走
    for (const t of TABLES) await pushTable(t, since);
    for (const t of TABLES) await pullTable(t, since);
    await setLastSync(startedAt);
    return { ok: true, message: '同步完成' };
  } catch (err) {
    // 同步失敗唔會影響本地資料 —— 下次再試就得
    return { ok: false, message: String(err) };
  }
}

/** Magic-link 登入：唔用密碼，單人 app 唔值得做密碼流程 */
export async function signIn(email: string): Promise<SyncResult> {
  if (!supabase) return { ok: false, message: '未設定雲端同步' };
  const { error } = await supabase.auth.signInWithOtp({ email });
  return error
    ? { ok: false, message: error.message }
    : { ok: true, message: '登入連結已寄出，查收電郵' };
}

export async function signOut() {
  await supabase?.auth.signOut();
}
