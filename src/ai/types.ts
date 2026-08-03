import type { IdeaWithUpdates } from '@/db/repo';

export type FragmentKind = 'thought' | 'todo';

export type Fragment = {
  id: string;
  /** 想法唔使標題；知識卡 title 喺 create_idea 時先生成 */
  title: string;
  body: string;
  kind?: FragmentKind;
  audio_path?: string | null;
  audio_ms?: number | null;
};

export type MergeAction = 'merge_into_idea' | 'create_idea' | 'create_todo';

export type MergeSuggestion = {
  fragment: Fragment;
  action: MergeAction;
  target: IdeaWithUpdates | null;
  confidence: number;
  rationale: string;
  /** action = merge_into_idea 先有：改寫後嘅完整 body */
  merged_body: string | null;
  changelog_title: string;
};

/**
 * AI 供應者介面。MVP 用本地啟發式（無 API key 都行到成個 loop），
 * W4/W5 換成 Claude API 實作，UI 唔使改。
 */
export type AIProvider = {
  name: string;
  /** [C] 將一段逐字稿拆成多個獨立想法／待辦（唔使 title） */
  splitTranscript(
    transcript: string,
  ): Promise<Omit<Fragment, 'id'>[]>;
  /** [D]+[E] 每個 fragment 判斷併入邊張知識卡、開新卡、定變成待辦 */
  suggestMerges(fragments: Fragment[], ideas: IdeaWithUpdates[]): Promise<MergeSuggestion[]>;
  /** 開新知識卡時先用：由 body 抽一個 title */
  titleFor(body: string): Promise<string>;
};

/** 低過呢個信心就強制降級為開新卡（PRD §6[E]） */
export const CONFIDENCE_FLOOR = 0.6;
