import type { TodoLane, TodoRow } from '@/db/repo';

/** 將扁平 rows 排成：根任務 → 其子任務（只一層） */
export function flattenTodoTree(rows: TodoRow[]): TodoRow[] {
  const roots = rows
    .filter((r) => !r.parent_id)
    .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
  const kids = new Map<string, TodoRow[]>();
  for (const r of rows) {
    if (!r.parent_id) continue;
    const list = kids.get(r.parent_id) ?? [];
    list.push(r);
    kids.set(r.parent_id, list);
  }
  for (const list of kids.values()) {
    list.sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
  }
  const out: TodoRow[] = [];
  for (const root of roots) {
    out.push(root);
    out.push(...(kids.get(root.id) ?? []));
  }
  // orphan children（parent 唔喺列表）→ 當根
  const seen = new Set(out.map((r) => r.id));
  for (const r of rows) {
    if (!seen.has(r.id)) out.push({ ...r, parent_id: null });
  }
  return out;
}

export type TodoTreePlacement = {
  id: string;
  parent_id: string | null;
  sort_order: number;
  lane: TodoLane;
};

/**
 * 根據拖曳後嘅扁平次序推斷主／子關係（最多一層）。
 * - 支線／雜項永遠係根
 * - 拖去主線根正下方，或插喺其子女中間 → 變子任務
 * - 拖去子女區塊之後（自己原本係根）→ 新根
 */
export function reconcileTodoTreeOrder(flat: TodoRow[]): TodoTreePlacement[] {
  const result: TodoTreePlacement[] = [];
  let currentMainRoot: string | null = null;
  let rootSort = 0;
  let childSort = 0;

  for (let i = 0; i < flat.length; i++) {
    const item = flat[i];
    const lane: TodoLane =
      item.lane === 'main' || item.lane === 'side' || item.lane === 'misc' ? item.lane : 'misc';

    if (lane !== 'main') {
      currentMainRoot = null;
      childSort = 0;
      result.push({ id: item.id, parent_id: null, sort_order: ++rootSort, lane });
      continue;
    }

    const prev = result[result.length - 1];
    const canNest =
      !!currentMainRoot &&
      !!prev &&
      (prev.id === currentMainRoot || prev.parent_id === currentMainRoot);

    let wantChild = false;
    if (canNest && currentMainRoot) {
      if (item.parent_id === currentMainRoot) wantChild = true;
      else if (prev!.id === currentMainRoot) wantChild = true;
      else if (item.parent_id != null && prev!.parent_id === currentMainRoot) wantChild = true;

      // 原本係根、而上一行係別人嘅子任務 → 開新根（拖出子女區）
      if (!item.parent_id && prev!.parent_id === currentMainRoot) wantChild = false;
    }

    // 唔可以做自己嘅子；唔可以有子任務嘅根再嵌套（先升子女）
    if (wantChild && currentMainRoot === item.id) wantChild = false;
    const hasKidsInFlat = flat.some((r) => r.parent_id === item.id);
    if (wantChild && hasKidsInFlat) wantChild = false;

    if (wantChild && currentMainRoot) {
      result.push({
        id: item.id,
        parent_id: currentMainRoot,
        sort_order: ++childSort,
        lane: 'main',
      });
    } else {
      currentMainRoot = item.id;
      childSort = 0;
      result.push({ id: item.id, parent_id: null, sort_order: ++rootSort, lane: 'main' });
    }
  }

  return result;
}
