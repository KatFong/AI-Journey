import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  createTodo,
  deleteTodo,
  editTodo,
  listDoneTodos,
  listOpenTodos,
  reorderTodos,
  setTodoDone,
  type TodoRow,
} from '@/db/repo';
import { relativeTime } from '@/lib/date';
import { invalidate, useDbVersion } from '@/state/store';
import { useAsyncQuery } from '@/state/useAsyncQuery';
import { C, R, S } from '@/theme/tokens';

/**
 * 待辦 tab —— Push 抽出嚟／手加；長按右邊 ☰ 拖曳調次序。
 */
export default function TodosScreen() {
  const insets = useSafeAreaInsets();
  const version = useDbVersion();
  const [draft, setDraft] = useState('');
  const [showDone, setShowDone] = useState(false);
  const [items, setItems] = useState<TodoRow[]>([]);

  const open = useAsyncQuery(() => listOpenTodos(), [version], [] as TodoRow[]);
  const done = useAsyncQuery(() => listDoneTodos(20), [version], [] as TodoRow[]);

  useEffect(() => {
    setItems(open);
  }, [open]);

  const submitDraft = useCallback(async () => {
    const body = draft.trim();
    if (!body) return;
    setDraft('');
    await createTodo({ body });
    invalidate();
  }, [draft]);

  const onDragEnd = useCallback(async ({ data }: { data: TodoRow[] }) => {
    setItems(data);
    await reorderTodos(data.map((t) => t.id));
    invalidate();
  }, []);

  const renderItem = useCallback(
    ({ item, drag, isActive }: RenderItemParams<TodoRow>) => (
      <ScaleDecorator>
        <TodoItem
          todo={item}
          dragging={isActive}
          onDrag={drag}
          onToggle={async () => {
            await setTodoDone(item.id, true);
            invalidate();
          }}
          onEdit={async (body) => {
            await editTodo(item.id, body);
            invalidate();
          }}
          onDelete={async () => {
            await deleteTodo(item.id);
            invalidate();
          }}
        />
      </ScaleDecorator>
    ),
    [],
  );

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + S.sm }]}>
        <Text style={styles.headerTitle}>待辦</Text>
        <Text style={styles.sub}>
          長按右邊 ☰ 拖動調次序。剔完就收埋。
        </Text>

        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={submitDraft}
          returnKeyType="done"
          blurOnSubmit
          placeholder="加一件要做嘅事…"
          placeholderTextColor={C.textFaint}
          style={styles.addInput}
        />
      </View>

      <DraggableFlatList
        data={items}
        keyExtractor={(t) => t.id}
        onDragEnd={onDragEnd}
        contentContainerStyle={styles.list}
        activationDistance={12}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>暫時冇待辦</Text>
            <Text style={styles.emptyHint}>
              講嘢時提到「要買／記得／約…」，Push 之後會出現喺度
            </Text>
          </View>
        }
        ListFooterComponent={
          done.length > 0 ? (
            <View style={styles.doneBlock}>
              <Pressable onPress={() => setShowDone((v) => !v)} style={styles.doneToggle}>
                <Text style={styles.doneToggleText}>
                  {showDone ? '收起' : '顯示'}已完成（{done.length}）
                </Text>
              </Pressable>
              {showDone
                ? done.map((t) => (
                    <TodoItem
                      key={t.id}
                      todo={t}
                      onToggle={async () => {
                        await setTodoDone(t.id, false);
                        invalidate();
                      }}
                      onEdit={async (body) => {
                        await editTodo(t.id, body);
                        invalidate();
                      }}
                      onDelete={async () => {
                        await deleteTodo(t.id);
                        invalidate();
                      }}
                    />
                  ))
                : null}
            </View>
          ) : null
        }
        renderItem={renderItem}
      />
    </View>
  );
}

function TodoItem({
  todo,
  dragging,
  onDrag,
  onToggle,
  onEdit,
  onDelete,
}: {
  todo: TodoRow;
  dragging?: boolean;
  onDrag?: () => void;
  onToggle: () => Promise<void>;
  onEdit: (body: string) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [text, setText] = useState(todo.body);
  const isDone = todo.done === 1;

  return (
    <Pressable
      style={[styles.row, dragging && styles.rowDragging]}
      onLongPress={() => {
        if (onDrag) return;
        Alert.alert(todo.body.slice(0, 40), undefined, [
          { text: '取消', style: 'cancel' },
          {
            text: '刪除',
            style: 'destructive',
            onPress: () => {
              void onDelete();
            },
          },
        ]);
      }}>
      <Pressable
        onPress={() => {
          void onToggle();
        }}
        hitSlop={10}
        style={[styles.check, isDone && styles.checkOn]}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isDone }}>
        {isDone ? <Text style={styles.checkMark}>✓</Text> : null}
      </Pressable>
      <View style={styles.rowMain}>
        <TextInput
          value={text}
          onChangeText={setText}
          onBlur={() => {
            if (text.trim() !== todo.body) void onEdit(text);
          }}
          multiline
          style={[styles.rowBody, isDone && styles.rowBodyDone]}
        />
        <Text style={styles.rowMeta}>
          {todo.source_fragment_id ? '由 Push 嚟 · ' : ''}
          {relativeTime(isDone ? todo.updated_at : todo.created_at)}
        </Text>
      </View>
      {!isDone && onDrag ? (
        <Pressable
          onLongPress={onDrag}
          delayLongPress={120}
          hitSlop={8}
          style={styles.handle}
          accessibilityLabel="拖動排序">
          <Text style={styles.handleGlyph}>☰</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { paddingHorizontal: S.lg, paddingBottom: S.md, gap: S.sm },
  headerTitle: { fontSize: 28, fontWeight: '700', color: C.text },
  sub: { fontSize: 13, lineHeight: 18, color: C.textDim },
  addInput: {
    marginTop: S.xs,
    fontSize: 16,
    lineHeight: 22,
    color: C.text,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.hairline,
  },
  list: { paddingBottom: 120 },
  empty: { paddingTop: 48, paddingHorizontal: S.xl, alignItems: 'center', gap: S.sm },
  emptyText: { color: C.textFaint, fontSize: 15 },
  emptyHint: { color: C.textFaint, fontSize: 13, textAlign: 'center', lineHeight: 18 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: S.md,
    paddingHorizontal: S.lg,
    paddingVertical: 12,
    backgroundColor: C.bg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.hairline,
  },
  rowDragging: {
    backgroundColor: C.card,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: R.pill,
    borderWidth: 1.5,
    borderColor: C.textFaint,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkOn: { backgroundColor: C.ink, borderColor: C.ink },
  checkMark: { color: '#fff', fontSize: 13, fontWeight: '700' },
  rowMain: { flex: 1, gap: 4 },
  rowBody: { fontSize: 16, lineHeight: 22, color: C.text, padding: 0 },
  rowBodyDone: { color: C.textFaint, textDecorationLine: 'line-through' },
  rowMeta: { fontSize: 11, color: C.textFaint },
  handle: { paddingHorizontal: 4, paddingVertical: 2 },
  handleGlyph: { fontSize: 18, color: C.textFaint, lineHeight: 24 },
  doneBlock: { marginTop: S.xl, paddingBottom: S.lg },
  doneToggle: { paddingHorizontal: S.lg, paddingVertical: S.sm },
  doneToggleText: { fontSize: 13, color: C.textDim, fontWeight: '600' },
});
