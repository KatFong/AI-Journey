import { useCallback, useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import {
  TODO_LANE_LABEL,
  createTodo,
  deleteTodo,
  editTodo,
  listTodoChildren,
  setTodoDeadline,
  setTodoDone,
  setTodoLane,
  type TodoLane,
  type TodoRow,
} from '@/db/repo';
import { addDays, toLocalDate } from '@/lib/date';
import { C, R, S } from '@/theme/tokens';

const LANES: TodoLane[] = ['main', 'side', 'misc'];

type Props = {
  todo: TodoRow | null;
  visible: boolean;
  onClose: () => void;
  onSaved: () => void;
};

/**
 * 長按待辦開啟：改類型、截止日、子任務。
 */
export function TodoEditPanel({ todo, visible, onClose, onSaved }: Props) {
  const insets = useSafeAreaInsets();
  const [body, setBody] = useState('');
  const [lane, setLane] = useState<TodoLane>('misc');
  const [deadline, setDeadline] = useState<string | null>(null);
  const [children, setChildren] = useState<TodoRow[]>([]);
  const [subDraft, setSubDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const reloadChildren = useCallback(async (parentId: string) => {
    setChildren(await listTodoChildren(parentId));
  }, []);

  useEffect(() => {
    if (!todo || !visible) return;
    setBody(todo.body);
    setLane(todo.lane === 'main' || todo.lane === 'side' || todo.lane === 'misc' ? todo.lane : 'misc');
    setDeadline(todo.deadline);
    setSubDraft('');
    void reloadChildren(todo.id);
  }, [todo, visible, reloadChildren]);

  const isRoot = !todo?.parent_id;
  const canHaveSubs = isRoot && lane === 'main' && todo?.done === 0;

  const save = async () => {
    if (!todo || saving) return;
    const trimmed = body.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      if (trimmed !== todo.body) await editTodo(todo.id, trimmed);
      if (lane !== todo.lane && isRoot) await setTodoLane(todo.id, lane);
      if ((deadline ?? null) !== (todo.deadline ?? null)) {
        await setTodoDeadline(todo.id, deadline);
      }
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const addSub = async () => {
    if (!todo || !canHaveSubs) return;
    const t = subDraft.trim();
    if (!t) return;
    setSubDraft('');
    await createTodo({
      body: t,
      day: todo.day || toLocalDate(),
      lane: 'main',
      parent_id: todo.id,
    });
    await reloadChildren(todo.id);
    onSaved();
  };

  const removeSub = async (id: string) => {
    await deleteTodo(id);
    if (todo) await reloadChildren(todo.id);
    onSaved();
  };

  const toggleSub = async (child: TodoRow) => {
    await setTodoDone(child.id, child.done !== 1, toLocalDate());
    if (todo) await reloadChildren(todo.id);
    onSaved();
  };

  const renameSub = async (child: TodoRow, next: string) => {
    const t = next.trim();
    if (!t || t === child.body) return;
    await editTodo(child.id, t);
    if (todo) await reloadChildren(todo.id);
    onSaved();
  };

  return (
    <Modal
      visible={visible && !!todo}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.root}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.top, { paddingTop: insets.top + S.md }]}>
          <Text style={styles.title}>編輯待辦</Text>
          <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="關閉">
            <Icon name="x" size={22} color={C.textDim} />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag">
          <Text style={styles.label}>內容</Text>
          <TextInput
            value={body}
            onChangeText={setBody}
            multiline
            style={styles.input}
            placeholder="待辦內容"
            placeholderTextColor={C.textFaint}
          />

          {isRoot ? (
            <>
              <Text style={styles.label}>類型</Text>
              <View style={styles.laneRow}>
                {LANES.map((k) => {
                  const on = lane === k;
                  return (
                    <Pressable
                      key={k}
                      onPress={() => setLane(k)}
                      style={[styles.laneChip, on && styles.laneChipOn]}>
                      <Text style={[styles.laneText, on && styles.laneTextOn]}>
                        {TODO_LANE_LABEL[k]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : (
            <Text style={styles.hint}>子任務跟住主線根任務</Text>
          )}

          <Text style={styles.label}>截止日</Text>
          <View style={styles.deadlineRow}>
            {[
              { key: 'today', label: '今日', value: toLocalDate() },
              { key: 'tomorrow', label: '聽日', value: addDays(toLocalDate(), 1) },
              { key: 'week', label: '七日後', value: addDays(toLocalDate(), 7) },
            ].map((opt) => {
              const on = deadline === opt.value;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => setDeadline(opt.value)}
                  style={[styles.laneChip, on && styles.laneChipOn]}>
                  <Text style={[styles.laneText, on && styles.laneTextOn]}>{opt.label}</Text>
                </Pressable>
              );
            })}
            <Pressable
              onPress={() => setDeadline(null)}
              style={[styles.laneChip, !deadline && styles.laneChipOn]}>
              <Text style={[styles.laneText, !deadline && styles.laneTextOn]}>無</Text>
            </Pressable>
          </View>
          {deadline ? <Text style={styles.deadlineValue}>{deadline}</Text> : null}

          {canHaveSubs || children.length > 0 ? (
            <>
              <Text style={styles.label}>子任務</Text>
              {children.map((c) => (
                <SubRow
                  key={c.id}
                  child={c}
                  onToggle={() => void toggleSub(c)}
                  onRename={(t) => void renameSub(c, t)}
                  onDelete={() => void removeSub(c.id)}
                />
              ))}
              {canHaveSubs ? (
                <View style={styles.subAdd}>
                  <TextInput
                    value={subDraft}
                    onChangeText={setSubDraft}
                    onSubmitEditing={() => void addSub()}
                    returnKeyType="done"
                    blurOnSubmit
                    placeholder="加子任務…"
                    placeholderTextColor={C.textFaint}
                    style={styles.subInput}
                  />
                  <Pressable onPress={() => void addSub()} hitSlop={8}>
                    <Icon name="plus" size={20} color={C.ink} />
                  </Pressable>
                </View>
              ) : null}
              {isRoot && lane !== 'main' ? (
                <Text style={styles.hint}>改成主線之後先可以加子任務</Text>
              ) : null}
            </>
          ) : null}

          <Pressable
            onPress={() => void save()}
            disabled={saving || !body.trim()}
            style={[styles.saveBtn, (!body.trim() || saving) && styles.saveDisabled]}>
            <Text style={styles.saveText}>{saving ? '儲存緊…' : '儲存'}</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function SubRow({
  child,
  onToggle,
  onRename,
  onDelete,
}: {
  child: TodoRow;
  onToggle: () => void;
  onRename: (body: string) => void;
  onDelete: () => void;
}) {
  const [text, setText] = useState(child.body);
  useEffect(() => {
    setText(child.body);
  }, [child.body, child.id]);
  const done = child.done === 1;

  return (
    <View style={styles.subRow}>
      <Pressable onPress={onToggle} style={[styles.subCheck, done && styles.subCheckOn]}>
        {done ? <Icon name="check" size={12} color="#fff" /> : null}
      </Pressable>
      <TextInput
        value={text}
        onChangeText={setText}
        onBlur={() => onRename(text)}
        editable={!done}
        style={[styles.subBody, done && styles.subBodyDone]}
      />
      <Pressable onPress={onDelete} hitSlop={8}>
        <Icon name="trash-2" size={16} color={C.textFaint} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: S.lg,
    paddingBottom: S.sm,
  },
  title: { fontSize: 20, fontWeight: '700', color: C.text },
  body: { paddingHorizontal: S.lg, gap: S.sm },
  label: {
    marginTop: S.md,
    fontSize: 12,
    fontWeight: '700',
    color: C.textFaint,
    letterSpacing: 0.4,
  },
  input: {
    fontSize: 17,
    lineHeight: 24,
    color: C.text,
    minHeight: 72,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.hairline,
  },
  laneRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  deadlineRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  laneChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: R.pill,
    backgroundColor: C.card,
  },
  laneChipOn: { backgroundColor: C.ink },
  laneText: { fontSize: 13, fontWeight: '600', color: C.textDim },
  laneTextOn: { color: '#fff' },
  deadlineValue: { fontSize: 13, color: C.textDim, fontVariant: ['tabular-nums'] },
  hint: { fontSize: 13, color: C.textFaint, lineHeight: 18 },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: S.sm,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.hairline,
  },
  subCheck: {
    width: 20,
    height: 20,
    borderRadius: R.pill,
    borderWidth: 1.5,
    borderColor: C.textFaint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subCheckOn: { backgroundColor: C.ink, borderColor: C.ink },
  subBody: { flex: 1, fontSize: 15, color: C.text, padding: 0 },
  subBodyDone: { color: C.textFaint, textDecorationLine: 'line-through' },
  subAdd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: S.sm,
    paddingVertical: 10,
  },
  subInput: { flex: 1, fontSize: 15, color: C.text, paddingVertical: 6 },
  saveBtn: {
    marginTop: S.lg,
    backgroundColor: C.ink,
    borderRadius: R.card,
    paddingVertical: 14,
    alignItems: 'center',
  },
  saveDisabled: { opacity: 0.4 },
  saveText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
