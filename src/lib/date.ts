/**
 * 全部「日」嘅概念都用裝置本地時區計，避免跨時區跳日（PRD §7 idea_day_activity）。
 * 格式一律 YYYY-MM-DD。
 */

export type LocalDate = string;

export function toLocalDate(d: Date = new Date()): LocalDate {
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function fromLocalDate(s: LocalDate): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s: LocalDate, n: number): LocalDate {
  const d = fromLocalDate(s);
  d.setDate(d.getDate() + n);
  return toLocalDate(d);
}

/** 週日為一週之始（對齊參考圖「日 一 二 三 四 五 六」） */
export function startOfWeek(s: LocalDate): LocalDate {
  const d = fromLocalDate(s);
  return addDays(s, -d.getDay());
}

export function weekDates(anchor: LocalDate): LocalDate[] {
  const start = startOfWeek(anchor);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export const WEEKDAY_ZH = ['日', '一', '二', '三', '四', '五', '六'] as const;

export function startOfMonth(s: LocalDate): LocalDate {
  return `${s.slice(0, 8)}01`;
}

export function endOfMonth(s: LocalDate): LocalDate {
  const d = fromLocalDate(s);
  return toLocalDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

export function addMonths(s: LocalDate, n: number): LocalDate {
  const d = fromLocalDate(s);
  return toLocalDate(new Date(d.getFullYear(), d.getMonth() + n, 1));
}

/** 月曆格：前面補空位對齊星期，長度為 7 的倍數 */
export function monthGrid(anchor: LocalDate): (LocalDate | null)[] {
  const first = startOfMonth(anchor);
  const lead = fromLocalDate(first).getDay();
  const days = Number(endOfMonth(anchor).slice(8, 10));
  const cells: (LocalDate | null)[] = Array.from({ length: lead }, () => null);
  for (let i = 0; i < days; i++) cells.push(addDays(first, i));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function monthLabel(s: LocalDate): string {
  return `${s.slice(0, 4)}年${Number(s.slice(5, 7))}月`;
}

export function dayOfMonth(s: LocalDate): number {
  return Number(s.slice(8, 10));
}

export function isToday(s: LocalDate): boolean {
  return s === toLocalDate();
}

export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  const m = Math.floor(total / 60);
  const sec = `${total % 60}`.padStart(2, '0');
  return `${m}:${sec}`;
}

/**
 * 卡片右上角嘅相對時間（PRD §5.1）。
 * 今日 → 12:41 ／ 昨日 → 昨天 ／ 2–6 日 → 上星期一 ／ 今年 → 3月12日 ／ 往年 → 2025年3月12日
 */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const today = toLocalDate(now);
  const that = toLocalDate(d);

  if (that === today) {
    const h = `${d.getHours()}`.padStart(2, '0');
    const m = `${d.getMinutes()}`.padStart(2, '0');
    return `${h}:${m}`;
  }
  if (that === addDays(today, -1)) return '昨天';

  const daysAgo = Math.round(
    (fromLocalDate(today).getTime() - fromLocalDate(that).getTime()) / 86400000,
  );
  if (daysAgo >= 2 && daysAgo <= 6) return `上星期${WEEKDAY_ZH[d.getDay()]}`;

  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

/** 「溫故知新」標籤文案，例如「3 個月前寫低」 */
export function agoLabel(iso: string, now: Date = new Date()): string {
  const days = Math.floor((now.getTime() - new Date(iso).getTime()) / 86400000);
  if (days >= 365) return `${Math.floor(days / 365)} 年前寫低`;
  if (days >= 30) return `${Math.floor(days / 30)} 個月前寫低`;
  return `${days} 日前寫低`;
}

/** 依時段變 Capture 頁嘅 prompt（PRD §5.4） */
export function capturePrompt(now: Date = new Date()): string {
  const h = now.getHours();
  if (h < 5) return '今晚仲諗緊咩？';
  if (h < 11) return '今朝諗到啲乜？';
  if (h < 18) return '而家諗緊咩？';
  return '今天過得怎麼樣？';
}
