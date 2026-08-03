import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { FlatList, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { Swipeable } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DismissKeyboard } from '@/components/DismissKeyboard';
import { Icon } from '@/components/Icon';
import {
  PUSH_BATCH_LIMIT,
  createTodo,
  deleteFragment,
  getFragment,
  listInbox,
  markFragmentPushed,
  restoreFragment,
  type FragmentRow,
} from '@/db/repo';
import { relativeTime } from '@/lib/date';
import { invalidate, useDbVersion } from '@/state/store';
import { offerUndo } from '@/state/undo';
import { useAsyncQuery } from '@/state/useAsyncQuery';
import { C, R, S, cardShadow } from '@/theme/tokens';

/**
 * 「想法」＝ 未 Push 嘅快速記錄（紀錄區）。
 * 手勢同待辦一樣：向左滑刪除、向右滑完成（收埋／變待辦）。
 */
export default function IdeasScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const version = useDbVersion();

  const rows = useAsyncQuery(() => listInbox(), [version], [] as FragmentRow[]);
  const canPush = rows.length > 0;
  const overflow = Math.max(0, rows.length - PUSH_BATCH_LIMIT);

  return (
    <DismissKeyboard>
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + S.sm }]}>
        <View style={styles.headerRow}>
          <Text style={styles.headerTitle}>想法</Text>
          {canPush ? (
            <Pressable
              onPress={() => router.push('/review')}
              style={styles.pushBtn}
              accessibilityRole="button"
              accessibilityLabel="Push 整理想法">
              <Text style={styles.pushText}>Push</Text>
            </Pressable>
          ) : null}
        </View>
        <Text style={styles.sub}>
          右滑完成 · 左滑刪除。Push 之後併入知識卡、開新卡，或者去「待辦」。
        </Text>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        contentContainerStyle={styles.list}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={Keyboard.dismiss}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>仲未有想法</Text>
            <Pressable onPress={() => router.push('/capture')} style={styles.emptyCta}>
              <Text style={styles.emptyCtaText}>撳 ＋ 講低第一個</Text>
            </Pressable>
          </View>
        }
        ListFooterComponent={
          overflow > 0 ? (
            <Text style={styles.overflow}>
              一次最多 Push {PUSH_BATCH_LIMIT} 個，餘下 {overflow} 個會留低
            </Text>
          ) : null
        }
        renderItem={({ item, index }) => (
          <ThoughtRow
            row={item}
            dimmed={index >= PUSH_BATCH_LIMIT}
            onDelete={async () => {
              const snap = await getFragment(item.id);
              await deleteFragment(item.id);
              invalidate();
              if (snap) {
                offerUndo({
                  message: '已刪除想法',
                  undo: async () => {
                    await restoreFragment(snap);
                  },
                });
              }
            }}
            onComplete={async () => {
              if (item.kind === 'todo') {
                await createTodo({
                  body: item.body.trim() || item.title.trim(),
                  source_fragment_id: item.id,
                });
              }
              await markFragmentPushed(item.id);
              invalidate();
            }}
          />
        )}
      />
    </View>
    </DismissKeyboard>
  );
}

function ThoughtRow({
  row,
  dimmed,
  onDelete,
  onComplete,
}: {
  row: FragmentRow;
  dimmed: boolean;
  onDelete: () => Promise<void>;
  onComplete: () => Promise<void>;
}) {
  const swipeRef = useRef<Swipeable>(null);
  const text = row.body.trim() || row.title.trim() || '（空白）';
  const isTodo = row.kind === 'todo';

  const renderLeftActions = () => (
    <View style={[styles.swipeAction, styles.swipeDone]}>
      <Icon name={isTodo ? 'check-square' : 'check'} size={18} color="#fff" />
      <Text style={styles.swipeActionText}>{isTodo ? '待辦' : '完成'}</Text>
    </View>
  );

  const renderRightActions = () => (
    <View style={[styles.swipeAction, styles.swipeDelete]}>
      <Icon name="trash-2" size={18} color="#fff" />
      <Text style={styles.swipeActionText}>刪除</Text>
    </View>
  );

  return (
    <Swipeable
      ref={swipeRef}
      renderLeftActions={renderLeftActions}
      renderRightActions={renderRightActions}
      overshootLeft={false}
      overshootRight={false}
      containerStyle={[styles.swipeWrap, dimmed && styles.cardDimmed]}
      onSwipeableOpen={(direction) => {
        if (direction === 'right') {
          swipeRef.current?.close();
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          void onComplete();
        } else if (direction === 'left') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          void onDelete();
        }
      }}>
      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.time}>{relativeTime(row.created_at)}</Text>
          <View style={styles.rowMain}>
            {isTodo ? <Text style={styles.todoTag}>將變待辦</Text> : null}
            <Text style={styles.body}>{text}</Text>
          </View>
        </View>
      </View>
    </Swipeable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { paddingHorizontal: S.lg, paddingBottom: S.md, gap: S.sm },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: { fontSize: 28, fontWeight: '700', color: C.text },
  pushBtn: {
    backgroundColor: C.ink,
    borderRadius: R.pill,
    paddingHorizontal: S.lg,
    paddingVertical: 7,
  },
  pushText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  sub: { fontSize: 13, lineHeight: 18, color: C.textDim },
  list: { paddingTop: S.xs, paddingBottom: 40 },
  swipeWrap: { marginBottom: S.md },
  card: {
    backgroundColor: C.card,
    borderRadius: R.card,
    padding: S.lg,
    marginHorizontal: S.lg,
    ...cardShadow,
  },
  cardDimmed: { opacity: 0.45 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: S.md,
  },
  rowMain: { flex: 1, gap: 6 },
  todoTag: {
    alignSelf: 'flex-start',
    fontSize: 11,
    fontWeight: '700',
    color: C.warn,
    backgroundColor: '#FFF6E5',
    overflow: 'hidden',
    borderRadius: R.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  time: {
    width: 44,
    fontSize: 12,
    lineHeight: 22,
    color: C.textFaint,
    fontVariant: ['tabular-nums'],
  },
  body: { fontSize: 15, lineHeight: 22, color: C.text },
  swipeAction: {
    width: 88,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginBottom: S.md,
    borderRadius: R.card,
  },
  swipeDelete: { backgroundColor: '#C4473A', marginRight: S.lg },
  swipeDone: { backgroundColor: C.ink, marginLeft: S.lg },
  swipeActionText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  empty: { paddingTop: 100, alignItems: 'center', gap: S.md },
  emptyText: { color: C.textFaint, fontSize: 15 },
  emptyCta: {
    backgroundColor: C.ink,
    borderRadius: R.pill,
    paddingHorizontal: S.lg,
    paddingVertical: 10,
  },
  emptyCtaText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  overflow: {
    textAlign: 'center',
    color: C.textFaint,
    fontSize: 12,
    marginTop: S.sm,
    paddingHorizontal: S.lg,
  },
});
