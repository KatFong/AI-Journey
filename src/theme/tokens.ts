import { Platform } from 'react-native';

/** 設計 token — 對齊參考圖：淺灰底、白色圓角卡、黑色實心主操作掣。 */
export const C = {
  bg: '#F2F2F4',
  card: '#FFFFFF',
  /** 卡入面嘅 Update 子卡 */
  subcard: '#F4F4F6',
  text: '#111113',
  textDim: '#8A8A8E',
  textFaint: '#B6B6BB',
  hairline: '#E6E6EA',
  /** 主操作（錄音掣、FAB、確認） */
  ink: '#111113',
  /** action: attach_update */
  purple: '#7C5CFF',
  purpleSoft: '#EFEBFF',
  /** action: create_idea */
  green: '#2FA84F',
  greenSoft: '#E6F5EA',
  /** 卡左上情緒點（MVP 固定色，見 PRD §13 Q6） */
  dot: '#FF5A5A',
  warn: '#E4A11B',
  danger: '#E5484D',
  overlay: 'rgba(16,16,20,0.55)',
} as const;

export const R = {
  card: 20,
  sub: 14,
  pill: 999,
} as const;

export const S = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

/** 系統原生字 —— 唔載自訂 font。sans 留空＝跟 OS 預設（iOS SF）。 */
export const F = {
  sans: undefined as string | undefined,
  serif: Platform.select({ ios: 'ui-serif', android: 'serif', default: 'serif' }),
} as const;

export const cardShadow = {
  shadowColor: '#000',
  shadowOpacity: 0.05,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 2,
} as const;

/** 動畫時長 — 對應 PRD §5.5 動畫規格表 */
export const D = {
  deal: 400,
  flip: 350,
  flyOut: 250,
  downgrade: 300,
  next: 200,
  settle: 600,
  reduced: 150,
} as const;
