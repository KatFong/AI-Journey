import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import DraggableFlatList, {
  ScaleDecorator,
  type RenderItemParams,
} from 'react-native-draggable-flatlist';
import { Swipeable } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { CalendarNav } from '@/components/CalendarNav';
import { DismissKeyboard } from '@/components/DismissKeyboard';
import { TodoEditPanel } from '@/components/TodoEditPanel';
import {
  TODO_LANE_LABEL,
  applyTodoTreeOrder,
  createTodo,
  deleteTodo,
  editTodo,
  getTodo,
  listDoneTodosForDay,
  listOpenTodos,
  restoreTodo,
  rolloverOpenTodosToToday,
  setTodoDone,
  todoStatsByDay,
  type TodoDayStats,
  type TodoLane,
  type TodoRow,
} from '@/db/repo';
import {
  WEEKDAY_ZH,
  addDays,
  addMonths,
  dayOfMonth,
  endOfMonth,
  isToday,
  monthGrid,
  monthLabel,
  startOfMonth,
  startOfWeek,
  toLocalDate,
  weekDates,
} from '@/lib/date';
import { flattenTodoTree, reconcileTodoTreeOrder } from '@/lib/todoTree';
import { invalidate, useDbVersion } from '@/state/store';
import { offerUndo } from '@/state/undo';
import { useAsyncQuery } from '@/state/useAsyncQuery';
import { C, R, S } from '@/theme/tokens';

type LaneFilter = TodoLane | 'all';

const FILTERS: { key: LaneFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'main', label: '主線' },
  { key: 'side', label: '支線' },
  { key: 'misc', label: '雜項' },
];

/**
 * 待辦：日曆 + 主線／支線／雜項。
 * 撳文字改內容；右邊編輯 icon 開面板；空白位長按拖曳；右滑完成、左滑睇／刪。
 */
export default function TodosScreen() {
  const insets = useSafeAreaInsets();
  const version = useDbVersion();
  const [draft, setDraft] = useState('');
  const [selected, setSelected] = useState(() => toLocalDate());
  const [expanded, setExpanded] = useState(false);
  const [anchor, setAnchor] = useState(() => toLocalDate());
  const [laneFilter, setLaneFilter] = useState<LaneFilter>('all');
  const [openItems, setOpenItems] = useState<TodoRow[]>([]);
  const [editing, setEditing] = useState<TodoRow | null>(null);

  const viewingToday = isToday(selected);
  const composeLane: TodoLane = laneFilter === 'all' ? 'misc' : laneFilter;

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        const moved = await rolloverOpenTodosToToday();
        if (cancelled) return;
        const today = toLocalDate();
        setSelected(today);
        setAnchor(today);
        if (moved > 0) invalidate();
      })();
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const days = useMemo(
    () => (expanded ? monthGrid(anchor) : weekDates(startOfWeek(anchor))),
    [anchor, expanded],
  );
  const range = useMemo(
    () =>
      expanded
        ? ([startOfMonth(anchor), endOfMonth(anchor)] as const)
        : ([weekDates(startOfWeek(anchor))[0], weekDates(startOfWeek(anchor))[6]] as const),
    [anchor, expanded],
  );

  const stats = useAsyncQuery(
    () => todoStatsByDay(range[0], range[1]),
    [range, version],
    new Map() as Map<string, TodoDayStats>,
  );
  const open = useAsyncQuery(
    () =>
      viewingToday
        ? listOpenTodos(selected, laneFilter)
        : Promise.resolve([] as TodoRow[]),
    [selected, viewingToday, laneFilter, version],
    [] as TodoRow[],
  );
  const done = useAsyncQuery(
    () => listDoneTodosForDay(selected, laneFilter),
    [selected, laneFilter, version],
    [] as TodoRow[],
  );

  useEffect(() => {
    setOpenItems(flattenTodoTree(open));
  }, [open]);

  const shift = (dir: -1 | 1) =>
    setAnchor(expanded ? addMonths(anchor, dir) : addDays(anchor, dir * 7));

  const submitDraft = useCallback(async () => {
    if (!viewingToday) return;
    const body = draft.trim();
    if (!body) return;
    setDraft('');
    await createTodo({ body, day: selected, lane: composeLane });
    invalidate();
  }, [draft, selected, viewingToday, composeLane]);

  const onDragEnd = useCallback(async ({ data }: { data: TodoRow[] }) => {
    const placements = reconcileTodoTreeOrder(data);
    const byId = new Map(data.map((t) => [t.id, t]));
    const next = placements.map((p) => {
      const row = byId.get(p.id)!;
      return { ...row, parent_id: p.parent_id, sort_order: p.sort_order, lane: p.lane };
    });
    setOpenItems(flattenTodoTree(next));
    await applyTodoTreeOrder(placements);
    invalidate();
  }, []);

  /** 復原後跳去今日未完成；若目前 filter 會濾走就改全部 */
  const uncompleteTodo = useCallback(
    async (todo: TodoRow) => {
      await setTodoDone(todo.id, false);
      const today = toLocalDate();
      setSelected(today);
      setAnchor(today);
      const lane =
        todo.lane === 'main' || todo.lane === 'side' || todo.lane === 'misc' ? todo.lane : 'misc';
      if (laneFilter !== 'all' && laneFilter !== lane) setLaneFilter('all');
      invalidate();
    },
    [laneFilter],
  );

  const openEdit = useCallback((todo: TodoRow) => {
    Keyboard.dismiss();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setEditing(todo);
  }, []);

  const removeTodo = useCallback(async (id: string) => {
    const snap = await getTodo(id);
    await deleteTodo(id);
    invalidate();
    if (snap) {
      offerUndo({
        message: '已刪除待辦',
        undo: async () => {
          await restoreTodo(snap);
        },
      });
    }
  }, []);

  const renderOpenItem = useCallback(
    ({ item, drag, isActive }: RenderItemParams<TodoRow>) => (
      <ScaleDecorator>
        <TodoItem
          todo={item}
          nested={!!item.parent_id}
          dragging={isActive}
          onDrag={drag}
          onOpenEdit={() => openEdit(item)}
          onComplete={async () => {
            await setTodoDone(item.id, true, selected);
            invalidate();
          }}
          onUncomplete={async () => {
            await uncompleteTodo(item);
          }}
          onEdit={async (body) => {
            await editTodo(item.id, body);
            invalidate();
          }}
          onDelete={async () => {
            await removeTodo(item.id);
          }}
        />
      </ScaleDecorator>
    ),
    [selected, openEdit, removeTodo, uncompleteTodo],
  );

  const dayStat = (d: string) => stats.get(d) ?? { done: 0, total: 0 };
  const selectedStat = dayStat(selected);

  return (
    <DismissKeyboard>
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + S.sm }]}>
        <Text style={styles.headerTitle}>待辦</Text>
        <Text style={styles.sub}>
          {viewingToday
            ? '撳文字改內容 · 右邊編輯開面板 · 空白位長按拖曳'
            : `呢日完成咗 ${selectedStat.done}／${selectedStat.total} 件`}
        </Text>
      </View>

      <CalendarNav
        label={monthLabel(anchor)}
        expanded={expanded}
        onPrev={() => shift(-1)}
        onNext={() => shift(1)}
        onLabelPress={() => setExpanded((v) => !v)}
      />

      <View style={styles.weekHead}>
        {WEEKDAY_ZH.map((w) => (
          <Text key={w} style={styles.weekHeadCell}>
            {w}
          </Text>
        ))}
      </View>

      <View style={styles.grid}>
        {days.map((d, i) => {
          if (!d) return <View key={`x${i}`} style={styles.cell} />;
          const active = d === selected;
          const st = dayStat(d);
          return (
            <Pressable
              key={d}
              onPress={() => setSelected(d)}
              style={styles.cell}
              accessibilityLabel={`${d}，完成 ${st.done}／共 ${st.total}`}>
              <View style={[styles.dayNumWrap, active && styles.dayNumActive]}>
                <Text
                  style={[
                    styles.dayNum,
                    active && styles.dayNumTextActive,
                    !active && isToday(d) && styles.dayNumToday,
                  ]}>
                  {dayOfMonth(d)}
                </Text>
              </View>
              <View style={styles.statRow}>
                <Text
                  style={[
                    styles.statDone,
                    st.done === 0 && styles.statZero,
                    active && st.done > 0 && styles.statOnActive,
                  ]}>
                  {st.done > 0 ? st.done : '·'}
                </Text>
                <Text style={styles.statSep}>/</Text>
                <Text
                  style={[
                    styles.statTotal,
                    st.total === 0 && styles.statZero,
                    active && st.total > 0 && styles.statOnActive,
                  ]}>
                  {st.total > 0 ? st.total : '·'}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.filters}>
        {FILTERS.map((f) => {
          const on = laneFilter === f.key;
          return (
            <Pressable
              key={f.key}
              onPress={() => {
                Keyboard.dismiss();
                setLaneFilter(f.key);
              }}
              style={[styles.filterChip, on && styles.filterChipOn]}>
              <Text style={[styles.filterText, on && styles.filterTextOn]}>{f.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {viewingToday ? (
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={submitDraft}
          returnKeyType="done"
          blurOnSubmit
          placeholder={`加${TODO_LANE_LABEL[composeLane]}任務…`}
          placeholderTextColor={C.textFaint}
          style={styles.addInput}
        />
      ) : null}

      <DraggableFlatList
        data={viewingToday ? openItems : []}
        keyExtractor={(t) => t.id}
        onDragEnd={onDragEnd}
        contentContainerStyle={styles.list}
        activationDistance={16}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={Keyboard.dismiss}
        ListEmptyComponent={
          viewingToday && done.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>呢類暫時冇待辦</Text>
              <Text style={styles.emptyHint}>
                長按拖去主線任務正下方，可以變子任務；左滑可睇任務
              </Text>
            </View>
          ) : !viewingToday && done.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>呢日冇完成紀錄</Text>
            </View>
          ) : openItems.length === 0 && viewingToday ? (
            <View style={styles.allDone}>
              <Text style={styles.allDoneText}>未完成已清晒</Text>
            </View>
          ) : null
        }
        ListFooterComponent={
          done.length > 0 ? (
            <View style={styles.doneBlock}>
              {viewingToday && openItems.length > 0 ? (
                <Text style={styles.doneLabel}>已完成</Text>
              ) : null}
              {done.map((t) => (
                <TodoItem
                  key={t.id}
                  todo={t}
                  nested={!!t.parent_id}
                  onOpenEdit={() => openEdit(t)}
                  onComplete={async () => {
                    await setTodoDone(t.id, true, selected);
                    invalidate();
                  }}
                  onUncomplete={async () => {
                    await uncompleteTodo(t);
                  }}
                  onEdit={async (body) => {
                    await editTodo(t.id, body);
                    invalidate();
                  }}
                  onDelete={async () => {
                    await removeTodo(t.id);
                  }}
                />
              ))}
            </View>
          ) : null
        }
        renderItem={renderOpenItem}
      />

      <TodoEditPanel
        todo={editing}
        visible={!!editing}
        onClose={() => setEditing(null)}
        onSaved={() => invalidate()}
      />
    </View>
    </DismissKeyboard>
  );
}

function TodoItem({
  todo,
  nested,
  dragging,
  onDrag,
  onOpenEdit,
  onComplete,
  onUncomplete,
  onEdit,
  onDelete,
}: {
  todo: TodoRow;
  nested?: boolean;
  dragging?: boolean;
  onDrag?: () => void;
  onOpenEdit: () => void;
  onComplete: () => Promise<void>;
  onUncomplete: () => Promise<void>;
  onEdit: (body: string) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [text, setText] = useState(todo.body);
  const [editingBody, setEditingBody] = useState(false);
  const inputRef = useRef<TextInput>(null);
  const swipeRef = useRef<Swipeable>(null);
  const isDone = todo.done === 1;
  const lane = todo.lane === 'main' || todo.lane === 'side' || todo.lane === 'misc' ? todo.lane : 'misc';

  useEffect(() => {
    setText(todo.body);
    setEditingBody(false);
  }, [todo.body, todo.id]);

  useEffect(() => {
    if (editingBody) inputRef.current?.focus();
  }, [editingBody]);

  const commitBody = useCallback(async () => {
    setEditingBody(false);
    if (text.trim() !== todo.body) await onEdit(text);
  }, [text, todo.body, onEdit]);

  const startDrag = useCallback(() => {
    if (!onDrag || dragging) return;
    Keyboard.dismiss();
    setEditingBody(false);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onDrag();
  }, [onDrag, dragging]);

  const renderLeftActions = () => (
    <View style={[styles.swipeAction, styles.swipeDone]}>
      <Icon name={isDone ? 'rotate-ccw' : 'check'} size={18} color="#fff" />
      <Text style={styles.swipeActionText}>{isDone ? '復原' : '完成'}</Text>
    </View>
  );

  const renderRightActions = () => (
    <View style={styles.swipeRight}>
      <Pressable
        style={[styles.swipeAction, styles.swipeView]}
        onPress={() => {
          swipeRef.current?.close();
          onOpenEdit();
        }}>
        <Icon name="eye" size={18} color="#fff" />
        <Text style={styles.swipeActionText}>睇任務</Text>
      </Pressable>
      <Pressable
        style={[styles.swipeAction, styles.swipeDelete]}
        onPress={() => {
          swipeRef.current?.close();
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          void onDelete();
        }}>
        <Icon name="trash-2" size={18} color="#fff" />
        <Text style={styles.swipeActionText}>刪除</Text>
      </Pressable>
    </View>
  );

  return (
    <Swipeable
      ref={swipeRef}
      enabled={!dragging && !editingBody}
      renderLeftActions={renderLeftActions}
      renderRightActions={renderRightActions}
      overshootLeft={false}
      overshootRight={false}
      onSwipeableOpen={(direction) => {
        if (direction === 'right') {
          swipeRef.current?.close();
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          void (isDone ? onUncomplete() : onComplete());
        }
      }}>
      <View
        style={[
          styles.row,
          nested && styles.rowNested,
          dragging && styles.rowDragging,
          isDone && styles.rowDone,
        ]}>
        {/* 空白位（勾選／分類／餘下空間）：長按拖曳 */}
        <Pressable
          onLongPress={onDrag ? startDrag : undefined}
          delayLongPress={220}
          disabled={dragging || !onDrag}
          style={styles.dragHit}
          hitSlop={4}>
          <View style={[styles.check, isDone && styles.checkOn]}>
            {isDone ? <Icon name="check" size={14} color="#fff" /> : null}
          </View>
        </Pressable>

        <View style={styles.rowMain}>
          <Pressable
            onLongPress={onDrag ? startDrag : undefined}
            delayLongPress={220}
            disabled={dragging || !onDrag}
            style={styles.rowMeta}>
            <View
              style={[
                styles.laneChip,
                lane === 'main'
                  ? styles.lane_main
                  : lane === 'side'
                    ? styles.lane_side
                    : styles.lane_misc,
              ]}>
              <Text style={styles.laneChipText}>
                {nested ? '子任務' : TODO_LANE_LABEL[lane]}
              </Text>
            </View>
            {todo.deadline ? (
              <Text style={styles.deadlineTag}>{todo.deadline.slice(5)}</Text>
            ) : null}
          </Pressable>

          {/* 撳文字 → 改內容（唔會觸發拖曳） */}
          {editingBody && !isDone ? (
            <TextInput
              ref={inputRef}
              value={text}
              onChangeText={setText}
              onBlur={() => void commitBody()}
              onSubmitEditing={() => void commitBody()}
              multiline
              blurOnSubmit
              style={styles.rowBody}
            />
          ) : (
            <Pressable
              onPress={() => {
                if (isDone || dragging) return;
                setEditingBody(true);
              }}
              disabled={dragging || isDone}>
              <Text style={[styles.rowBody, isDone && styles.rowBodyDone]}>
                {text || ' '}
              </Text>
            </Pressable>
          )}

          {/* 文字下方空白：長按拖曳 */}
          {onDrag && !editingBody ? (
            <Pressable
              onLongPress={startDrag}
              delayLongPress={220}
              disabled={dragging}
              style={styles.dragPad}
            />
          ) : null}
        </View>

        <Pressable
          onPress={() => {
            Keyboard.dismiss();
            setEditingBody(false);
            onOpenEdit();
          }}
          hitSlop={10}
          style={styles.editBtn}
          accessibilityLabel="編輯任務"
          accessibilityRole="button">
          <Icon name="edit-2" size={16} color={C.textFaint} />
        </Pressable>
      </View>
    </Swipeable>
  );
}


const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { paddingHorizontal: S.lg, paddingBottom: S.sm, gap: 4 },
  headerTitle: { fontSize: 28, fontWeight: '700', color: C.text },
  sub: { fontSize: 13, lineHeight: 18, color: C.textDim },
  weekHead: { flexDirection: 'row', paddingHorizontal: S.md },
  weekHeadCell: { flex: 1, textAlign: 'center', fontSize: 11, color: C.textFaint },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: S.md, paddingBottom: S.sm },
  cell: { width: `${100 / 7}%`, alignItems: 'center', gap: 2, paddingVertical: 4 },
  dayNumWrap: {
    width: 32,
    height: 32,
    borderRadius: R.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNumActive: { backgroundColor: C.ink },
  dayNum: { fontSize: 15, color: C.text },
  dayNumTextActive: { color: '#fff', fontWeight: '600' },
  dayNumToday: { fontWeight: '700' },
  statRow: { flexDirection: 'row', gap: 1, minHeight: 14, alignItems: 'center' },
  statDone: { fontSize: 10, fontWeight: '700', color: C.text, fontVariant: ['tabular-nums'] },
  statTotal: { fontSize: 10, fontWeight: '600', color: C.textFaint, fontVariant: ['tabular-nums'] },
  statSep: { fontSize: 9, color: C.textFaint },
  statZero: { color: C.hairline },
  statOnActive: { color: C.textDim },
  filters: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: S.lg,
    paddingBottom: S.sm,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: R.pill,
    backgroundColor: C.card,
  },
  filterChipOn: { backgroundColor: C.ink },
  filterText: { fontSize: 13, fontWeight: '600', color: C.textDim },
  filterTextOn: { color: '#fff' },
  addInput: {
    marginHorizontal: S.lg,
    marginBottom: S.sm,
    fontSize: 16,
    lineHeight: 22,
    color: C.text,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.hairline,
  },
  list: { paddingBottom: 40 },
  empty: { paddingTop: 36, paddingHorizontal: S.xl, alignItems: 'center', gap: S.sm },
  emptyText: { color: C.textFaint, fontSize: 15 },
  emptyHint: { color: C.textFaint, fontSize: 13, textAlign: 'center', lineHeight: 18 },
  allDone: { paddingVertical: S.md, paddingHorizontal: S.lg },
  allDoneText: { fontSize: 13, color: C.textFaint },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: S.md,
    paddingLeft: S.lg,
    paddingRight: S.lg,
    paddingVertical: 12,
    backgroundColor: C.bg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.hairline,
  },
  /** 子任務：縮入主線勾選欄位寬度，排喺父任務內容下方 */
  rowNested: {
    paddingLeft: S.lg + 24 + S.md,
    backgroundColor: C.card,
    borderLeftWidth: 2,
    borderLeftColor: C.hairline,
  },
  rowDone: { opacity: 0.72 },
  rowDragging: {
    backgroundColor: C.card,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  dragHit: { paddingTop: 2 },
  dragPad: { minHeight: 12, alignSelf: 'stretch' },
  check: {
    width: 24,
    height: 24,
    borderRadius: R.pill,
    borderWidth: 1.5,
    borderColor: C.textFaint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: C.ink, borderColor: C.ink },
  rowMain: { flex: 1, gap: 4, minWidth: 0 },
  rowMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
  },
  laneChip: {
    borderRadius: R.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  lane_main: { backgroundColor: C.purpleSoft },
  lane_side: { backgroundColor: C.greenSoft },
  lane_misc: { backgroundColor: C.subcard },
  laneChipText: { fontSize: 11, fontWeight: '700', color: C.textDim },
  deadlineTag: {
    fontSize: 11,
    fontWeight: '600',
    color: C.textFaint,
    fontVariant: ['tabular-nums'],
  },
  rowBody: { fontSize: 16, lineHeight: 22, color: C.text, padding: 0 },
  rowBodyDone: { color: C.textFaint, textDecorationLine: 'line-through' },
  editBtn: {
    paddingTop: 4,
    paddingLeft: 4,
  },
  swipeRight: { flexDirection: 'row' },
  swipeAction: {
    width: 88,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  swipeDelete: { backgroundColor: '#C4473A' },
  swipeView: { backgroundColor: C.textDim },
  swipeDone: { backgroundColor: C.ink },
  swipeActionText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  doneBlock: { marginTop: S.sm, paddingBottom: S.lg },
  doneLabel: {
    paddingHorizontal: S.lg,
    paddingVertical: S.sm,
    fontSize: 12,
    fontWeight: '600',
    color: C.textFaint,
  },
});
