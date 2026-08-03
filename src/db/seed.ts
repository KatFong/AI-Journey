import { addUpdate, createIdea } from './repo';
import { db, nowISO } from './schema';

/** Dogfood 用嘅示範資料 —— 只喺完全空嘅時候寫一次。 */
export async function seedIfEmpty() {
  const n =
    (await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ideas`))?.n ?? 0;
  if (n > 0) return;

  const a = await createIdea({
    title: '用語音記低想法嘅 app',
    body: '唔想再開一堆散 note。同一個想法喺唔同時間諗到，應該 merge 返入原本嗰張卡，而唔係變成五條各自獨立嘅 note。',
  });
  await addUpdate({ idea_id: a, title: 'Push 要有 Merge Review', body: 'AI 判斷錯一次，用戶就永遠唔再信。' });
  await addUpdate({ idea_id: a, title: '加返 tag 其實冇用', body: '自己都唔會點返去睇 tag。' });

  const b = await createIdea({
    title: '關於房貸的奇特想法',
    body: '今天腦中突然閃過一個有些不尋常的念頭：如果將供款週期同人生階段對齊，而唔係跟銀行嘅標準年期，會點？',
  });

  // 造一張舊卡，示範 feed 嘅「溫故知新」效果
  const old = await createIdea({
    title: '週末想去離島行山',
    body: '成日話去，成日都冇去。下次應該直接約定日子。',
  });
  const longAgo = new Date(Date.now() - 100 * 86400000).toISOString();
  await db.runAsync(
    `UPDATE ideas SET created_at = ?, updated_at = ?, last_activity_at = ? WHERE id = ?`,
    [longAgo, longAgo, longAgo, old],
  );
  await db.runAsync(`UPDATE idea_day_activity SET local_date = ? WHERE idea_id = ?`, [
    longAgo.slice(0, 10),
    old,
  ]);

  void nowISO;
  void b;
}
