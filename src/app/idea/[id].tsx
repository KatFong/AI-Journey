import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  Alert,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DismissKeyboard } from '@/components/DismissKeyboard';
import {
  archiveIdea,
  deleteUpdate,
  editUpdate,
  getIdea,
  markUpdateRead,
  promoteUpdate,
  unarchiveIdea,
  updateIdea,
  type Update,
} from '@/db/repo';
import { relativeTime } from '@/lib/date';
import { invalidate, useDbVersion } from '@/state/store';
import { offerUndo } from '@/state/undo';
import { useAsyncQuery } from '@/state/useAsyncQuery';
import { C, R, S, cardShadow } from '@/theme/tokens';

export default function IdeaDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const version = useDbVersion();

  const idea = useAsyncQuery(() => (id ? getIdea(id) : Promise.resolve(null)), [id, version], null);
  const [openUpdate, setOpenUpdate] = useState<Update | null>(null);

  const save = useCallback(
    async (patch: { title?: string; body?: string }) => {
      if (!id) return;
      await updateIdea(id, patch);
      invalidate();
    },
    [id],
  );

  if (!idea) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + S.lg }]}>
        <Text style={styles.missing}>搵唔到呢張卡</Text>
      </View>
    );
  }

  return (
    <DismissKeyboard>
    <View style={styles.root}>
      <View style={[styles.topBar, { paddingTop: insets.top + S.sm }]}>
        <Pressable onPress={() => { Keyboard.dismiss(); router.back(); }} hitSlop={12}>
          <Text style={styles.back}>‹ 返回</Text>
        </Pressable>
        <Pressable
          hitSlop={12}
          onPress={() =>
            Alert.alert('封存呢張卡？', '之後喺 feed 同列表都唔會再見到。', [
              { text: '取消', style: 'cancel' },
              {
                text: '封存',
                style: 'destructive',
                onPress: async () => {
                  const ideaId = idea.id;
                  await archiveIdea(ideaId);
                  invalidate();
                  offerUndo({
                    message: '已封存知識卡',
                    undo: async () => {
                      await unarchiveIdea(ideaId);
                    },
                  });
                  router.back();
                },
              },
            ])
          }>
          <Text style={styles.archive}>封存</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScrollBeginDrag={Keyboard.dismiss}>
        <TextInput
          defaultValue={idea.title}
          onEndEditing={(e) => save({ title: e.nativeEvent.text })}
          style={styles.title}
          multiline
          placeholder="想法標題"
          placeholderTextColor={C.textFaint}
        />
        <Text style={styles.time}>{relativeTime(idea.last_activity_at)}</Text>

        <TextInput
          defaultValue={idea.body}
          onEndEditing={(e) => save({ body: e.nativeEvent.text })}
          style={styles.body}
          multiline
          placeholder="內容"
          placeholderTextColor={C.textFaint}
        />

        <Text style={styles.sectionTitle}>Change log · {idea.updates.length} 次改動</Text>
        {idea.updates.length === 0 ? (
          <Text style={styles.noLog}>仲未有改動</Text>
        ) : (
          idea.updates.map((u) => (
            <Pressable
              key={u.id}
              style={styles.logCard}
              onPress={async () => {
                await markUpdateRead(u.id);
                invalidate();
                setOpenUpdate(u);
              }}>
              <View style={styles.logHead}>
                {u.state === 'unread' ? <View style={styles.unread} /> : null}
                <Text style={styles.logTitle} numberOfLines={1}>
                  {u.title}
                </Text>
                <Text style={styles.logTime}>{relativeTime(u.created_at)}</Text>
              </View>
            </Pressable>
          ))
        )}
      </ScrollView>

      <UpdateSheet
        update={openUpdate}
        onClose={() => setOpenUpdate(null)}
        onChanged={() => invalidate()}
      />
    </View>
    </DismissKeyboard>
  );
}

/** Change log 條目嘅 popup（PRD §5.2） */
function UpdateSheet({
  update,
  onClose,
  onChanged,
}: {
  update: Update | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  if (!update) return null;

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + S.lg }]}>
        <TextInput
          defaultValue={update.title}
          onEndEditing={async (e) => {
            await editUpdate(update.id, { title: e.nativeEvent.text });
            onChanged();
          }}
          style={styles.sheetTitle}
          multiline
        />
        <TextInput
          defaultValue={update.body}
          onEndEditing={async (e) => {
            await editUpdate(update.id, { body: e.nativeEvent.text });
            onChanged();
          }}
          style={styles.sheetBody}
          multiline
          placeholder="（冇內容）"
          placeholderTextColor={C.textFaint}
        />
        <View style={styles.sheetActions}>
          <Pressable
            style={styles.sheetBtn}
            onPress={async () => {
              const newId = await promoteUpdate(update.id);
              onChanged();
              onClose();
              if (newId) router.replace(`/idea/${newId}`);
            }}>
            <Text style={styles.sheetBtnText}>獨立成新卡</Text>
          </Pressable>
          <Pressable
            style={styles.sheetBtn}
            onPress={async () => {
              await deleteUpdate(update.id);
              onChanged();
              onClose();
            }}>
            <Text style={[styles.sheetBtnText, { color: C.danger }]}>刪除</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: S.lg,
    paddingBottom: S.sm,
  },
  back: { fontSize: 16, color: C.textDim },
  archive: { fontSize: 14, color: C.textDim },
  content: { padding: S.lg, paddingBottom: 60 },
  missing: { textAlign: 'center', color: C.textFaint, marginTop: 60 },
  title: { fontSize: 24, fontWeight: '700', color: C.text, padding: 0 },
  time: { fontSize: 12, color: C.textFaint, marginTop: S.xs, marginBottom: S.lg },
  body: {
    fontSize: 16,
    lineHeight: 24,
    color: C.text,
    backgroundColor: C.card,
    borderRadius: R.card,
    padding: S.lg,
    minHeight: 140,
    textAlignVertical: 'top',
  },
  sectionTitle: { marginTop: S.xl, marginBottom: S.sm, fontSize: 13, color: C.textFaint },
  noLog: { fontSize: 13, color: C.textFaint },
  logCard: {
    backgroundColor: C.card,
    borderRadius: R.sub,
    padding: S.md,
    marginBottom: S.sm,
    ...cardShadow,
    shadowOpacity: 0.03,
  },
  logHead: { flexDirection: 'row', alignItems: 'center', gap: S.sm },
  unread: { width: 5, height: 5, borderRadius: 3, backgroundColor: C.purple },
  logTitle: { flex: 1, fontSize: 14, color: C.text },
  logTime: { fontSize: 11, color: C.textFaint },

  backdrop: { flex: 1, backgroundColor: C.overlay },
  sheet: {
    backgroundColor: C.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: S.lg,
    gap: S.md,
  },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: C.text, padding: 0 },
  sheetBody: { fontSize: 15, lineHeight: 22, color: C.textDim, minHeight: 80, padding: 0 },
  sheetActions: { flexDirection: 'row', gap: S.md },
  sheetBtn: {
    flex: 1,
    backgroundColor: C.subcard,
    borderRadius: R.pill,
    paddingVertical: 12,
    alignItems: 'center',
  },
  sheetBtnText: { fontSize: 14, fontWeight: '600', color: C.text },
});
