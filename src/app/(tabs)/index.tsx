import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Keyboard, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DismissKeyboard } from '@/components/DismissKeyboard';
import { IdeaCard } from '@/components/IdeaCard';
import { listFeed, markSeen, type FeedItem } from '@/db/repo';
import { getSessionSeed, invalidate, reshuffleFeed, useDbVersion } from '@/state/store';
import { useAsyncQuery } from '@/state/useAsyncQuery';
import { C, S } from '@/theme/tokens';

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
    <DismissKeyboard>
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + S.sm }]}>
        <Text style={styles.headerTitle}>首頁</Text>
      </View>

      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        contentContainerStyle={styles.list}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={Keyboard.dismiss}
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
    </View>
    </DismissKeyboard>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { paddingHorizontal: S.lg, paddingBottom: S.md },
  headerTitle: { fontSize: 28, fontWeight: '700', color: C.text },
  list: { paddingTop: S.xs, paddingBottom: 40 },
  empty: { paddingTop: 120, alignItems: 'center' },
  emptyText: { color: C.textFaint, fontSize: 15 },
});
