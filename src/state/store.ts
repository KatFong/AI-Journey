import { useSyncExternalStore } from 'react';
import type { Fragment, MergeSuggestion } from '@/ai';

/* ----------------------- DB 版本（寫入後重新查詢） ---------------------- */

let version = 0;
const listeners = new Set<() => void>();

function emit() {
  version += 1;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** 任何寫入之後叫一次，畫面自動重新查詢 */
export function invalidate() {
  emit();
}

export function useDbVersion(): number {
  return useSyncExternalStore(
    subscribe,
    () => version,
    () => version,
  );
}

/* ------------------------- Feed session seed ------------------------- */

let sessionSeed = Math.floor(Math.random() * 1e9);

/** 下拉刷新／冷啟動 → 換 seed，feed 重新洗牌（PRD §5.1） */
export function reshuffleFeed() {
  sessionSeed = Math.floor(Math.random() * 1e9);
  emit();
}

export function getSessionSeed() {
  return sessionSeed;
}

/* --------------------- Push 待處理內容（跨路由） --------------------- */

type PendingPush = {
  captureId: string | null;
  fragments: Fragment[];
  suggestions: MergeSuggestion[];
};

let pending: PendingPush = { captureId: null, fragments: [], suggestions: [] };

export function setPending(next: PendingPush) {
  pending = next;
}

export function getPending(): PendingPush {
  return pending;
}

export function clearPending() {
  pending = { captureId: null, fragments: [], suggestions: [] };
}
