import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IdeaCard } from '@/components/IdeaCard';
import { listAllIdeas, type IdeaWithUpdates } from '@/db/repo';
import { useDbVersion } from '@/state/store';
import { useAsyncQuery } from '@/state/useAsyncQuery';
import { C, R, S } from '@/theme/tokens';

export default function IdeasScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const version = useDbVersion();
  const [q, setQ] = useState('');

  const items = useAsyncQuery(
    () => listAllIdeas(q),
    [q, version],
    [] as IdeaWithUpdates[],
  );

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + S.sm }]}>
        <Text style={styles.headerTitle}>想法</Text>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="搵想法…"
          placeholderTextColor={C.textFaint}
          style={styles.search}
          clearButtonMode="while-editing"
          returnKeyType="search"
        />
      </View>

      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        contentContainerStyle={styles.list}
        keyboardDismissMode="on-drag"
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>{q ? '搵唔到' : '仲未有想法'}</Text>
          </View>
        }
        renderItem={({ item }) => (
          <IdeaCard idea={item} onPress={() => router.push(`/idea/${item.id}`)} />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { paddingHorizontal: S.lg, paddingBottom: S.md, gap: S.md },
  headerTitle: { fontSize: 28, fontWeight: '700', color: C.text },
  search: {
    backgroundColor: C.card,
    borderRadius: R.sub,
    paddingHorizontal: S.md,
    paddingVertical: 10,
    fontSize: 15,
    color: C.text,
  },
  list: { paddingTop: S.xs, paddingBottom: 40 },
  empty: { paddingTop: 100, alignItems: 'center' },
  emptyText: { color: C.textFaint, fontSize: 15 },
});
