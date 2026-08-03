import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IdeaCard } from '@/components/IdeaCard';
import { inboxCount, listFeed, markSeen, type FeedItem } from '@/db/repo';
import { getSessionSeed, invalidate, reshuffleFeed, useDbVersion } from '@/state/store';
import { useAsyncQuery } from '@/state/useAsyncQuery';
import { C, R, S, cardShadow } from '@/theme/tokens';

export default function FeedScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const version = useDbVersion();
  const [refreshing, setRefreshing] = useState(false);

  const items = useAsyncQuery(
    () => listFeed(getSessionSeed()),
    [version],
    [] as FeedItem[],
  );
  const pending = useAsyncQuery(() => inboxCount(), [version], 0);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    reshuffleFeed();
    setTimeout(() => setRefreshing(false), 350);
  }, []);

  /** 卡片喺 feed 見過就記低，短期唔會再浮返出嚟（PRD §5.1） */
  const onViewable = useCallback(
    ({ viewableItems }: { viewableItems: { key: string }[] }) => {
      viewableItems.forEach((v) => {
        void markSeen(v.key);
      });
    },
    [],
  );

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + S.sm }]}>
        <Text style={styles.headerTitle}>首頁</Text>
      </View>

      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        contentContainerStyle={styles.list}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 60, minimumViewTime: 1000 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.textFaint} />
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>撳 ＋ 講低你第一個諗法</Text>
          </View>
        }
        renderItem={({ item }) => (
          <IdeaCard
            idea={item}
            resurfaced={item.resurfaced}
            onPress={() => {
              invalidate();
              router.push(`/idea/${item.id}`);
            }}
          />
        )}
      />

      <Pressable
        onPress={() => router.push('/capture')}
        style={({ pressed }) => [
          styles.fab,
          { bottom: S.xl },
          pressed && { transform: [{ scale: 0.94 }] },
        ]}
        accessibilityRole="button"
        accessibilityLabel="新增想法">
        <Text style={styles.fabPlus}>＋</Text>
        {pending > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{pending}</Text>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { paddingHorizontal: S.lg, paddingBottom: S.md },
  headerTitle: { fontSize: 28, fontWeight: '700', color: C.text },
  list: { paddingTop: S.xs, paddingBottom: 120 },
  empty: { paddingTop: 120, alignItems: 'center' },
  emptyText: { color: C.textFaint, fontSize: 15 },
  fab: {
    position: 'absolute',
    right: S.xl,
    width: 58,
    height: 58,
    borderRadius: R.pill,
    backgroundColor: C.ink,
    alignItems: 'center',
    justifyContent: 'center',
    ...cardShadow,
    shadowOpacity: 0.2,
  },
  fabPlus: { color: '#fff', fontSize: 30, lineHeight: 34, fontWeight: '300' },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 22,
    height: 22,
    borderRadius: R.pill,
    backgroundColor: C.purple,
    borderWidth: 2,
    borderColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
});
