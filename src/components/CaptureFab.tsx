import { useRouter } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { inboxCount } from '@/db/repo';
import { useDbVersion } from '@/state/store';
import { useAsyncQuery } from '@/state/useAsyncQuery';
import { C, R, S, cardShadow } from '@/theme/tokens';

/**
 * 四個 tab 共用嘅黑色 ＋。
 * 放喺 Tabs layout，capture／review 等 modal 唔會見到。
 */
export function CaptureFab({ bottom }: { bottom?: number }) {
  const router = useRouter();
  const version = useDbVersion();
  const pending = useAsyncQuery(() => inboxCount(), [version], 0);
  const fabBottom = bottom ?? (Platform.OS === 'ios' ? 100 : 80);

  return (
    <Pressable
      onPress={() => router.push('/capture')}
      style={({ pressed }) => [
        styles.fab,
        { bottom: fabBottom },
        pressed && { transform: [{ scale: 0.94 }] },
      ]}
      accessibilityRole="button"
      accessibilityLabel="新增想法">
      <Text style={styles.fabPlus}>＋</Text>
      {pending > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{pending > 99 ? '99+' : pending}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    right: S.xl,
    width: 58,
    height: 58,
    borderRadius: R.pill,
    backgroundColor: C.ink,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
    ...cardShadow,
    shadowOpacity: 0.2,
    elevation: 8,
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
