/**
 * 刪除後短暫可復原。UI 用 UndoBar 顯示喺畫面頂。
 */

type UndoEntry = {
  id: string;
  message: string;
  undo: () => Promise<void>;
  expiresAt: number;
};

let pending: UndoEntry | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
let seq = 0;

const TTL_MS = 7000;

function emit() {
  for (const l of listeners) l();
}

export function getUndoEntry(): UndoEntry | null {
  return pending;
}

export function subscribeUndo(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearUndo() {
  if (timer) clearTimeout(timer);
  timer = null;
  pending = null;
  emit();
}

/** 登記一次可復原動作；會取代上一次未過期嘅復原 */
export function offerUndo(opts: { message: string; undo: () => Promise<void> }) {
  if (timer) clearTimeout(timer);
  seq += 1;
  const id = `undo_${seq}`;
  pending = {
    id,
    message: opts.message,
    undo: opts.undo,
    expiresAt: Date.now() + TTL_MS,
  };
  emit();
  timer = setTimeout(() => {
    if (pending?.id === id) {
      pending = null;
      emit();
    }
  }, TTL_MS);
}

export async function performUndo() {
  const entry = pending;
  if (!entry) return;
  clearUndo();
  await entry.undo();
}
