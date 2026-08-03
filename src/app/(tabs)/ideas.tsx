import { useRouter } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import {
  PUSH_BATCH_LIMIT,
  deleteFragment,
  listInbox,
  type FragmentRow,
} from '@/db/repo';
import { formatDuration, relativeTime } from '@/lib/date';
import { invalidate, useDbVersion } from '@/state/store';
import { useAsyncQuery } from '@/state/useAsyncQuery';
import { C, R, S, cardShadow } from '@/theme/tokens';

/**
 * 「想法」＝ 未 Push 嘅快速記錄（紀錄區）。
 * 冇標題 —— 一行／一段 body 就係一個想法；Push 先觸發 AI 併入知識卡／開新卡／待辦。
 * 知識卡喺首頁；待辦喺「待辦」tab；日記視圖喺「我」。
 */
export default function IdeasScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const version = useDbVersion();

  const rows = useAsyncQuery(() => listInbox(), [version], [] as FragmentRow[]);
  const canPush = rows.length > 0;
  const overflow = Math.max(0, rows.length - PUSH_BATCH_LIMIT);

  return (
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
          快速記錄，唔使標題。Push 之後會併入知識卡、開新卡，或者去「待辦」。
        </Text>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        contentContainerStyle={styles.list}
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
              await deleteFragment(item.id);
              invalidate();
            }}
          />
        )}
      />
    </View>
  );
}

function ThoughtRow({
  row,
  dimmed,
  onDelete,
}: {
  row: FragmentRow;
  dimmed: boolean;
  onDelete: () => Promise<void>;
}) {
  const text = row.body.trim() || row.title.trim() || '（空白）';
  const isTodo = row.kind === 'todo';

  return (
    <View style={[styles.card, dimmed && styles.cardDimmed]}>
      <View style={styles.cardTop}>
        {isTodo ? (
          <Text style={styles.todoTag}>將變待辦</Text>
        ) : row.audio_path ? (
          <View style={styles.meta}>
            <Icon name="mic" size={11} color={C.textFaint} />
            <Text style={styles.metaText}>{formatDuration(row.audio_ms ?? 0)}</Text>
          </View>
        ) : (
          <View />
        )}
        <Text style={styles.time}>{relativeTime(row.created_at)}</Text>
      </View>
      <Text style={styles.body}>{text}</Text>
      <Pressable onPress={onDelete} hitSlop={10} style={styles.delete}>
        <Icon name="minus" size={18} color={C.textFaint} />
      </Pressable>
    </View>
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
  card: {
    backgroundColor: C.card,
    borderRadius: R.card,
    padding: S.lg,
    marginHorizontal: S.lg,
    marginBottom: S.md,
    ...cardShadow,
  },
  cardDimmed: { opacity: 0.45 },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: S.xs,
  },
  todoTag: {
    fontSize: 11,
    fontWeight: '700',
    color: C.warn,
    backgroundColor: '#FFF6E5',
    overflow: 'hidden',
    borderRadius: R.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { fontSize: 11, color: C.textFaint },
  time: { fontSize: 12, color: C.textFaint },
  body: { fontSize: 15, lineHeight: 22, color: C.text, paddingRight: 20 },
  delete: { position: 'absolute', top: S.md, right: S.md },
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
