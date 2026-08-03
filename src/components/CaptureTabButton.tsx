import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { inboxCount } from '@/db/repo';
import { useDbVersion } from '@/state/store';
import { useAsyncQuery } from '@/state/useAsyncQuery';
import { C, R, cardShadow } from '@/theme/tokens';

/**
 * Tab bar 中間浮起嘅黑色 ＋。
 * 短按 → Capture；長按 → Capture 並即刻開錄音模式。
 */
export function CaptureTabButton() {
  const router = useRouter();
  const version = useDbVersion();
  const pending = useAsyncQuery(() => inboxCount(), [version], 0);

  const openCapture = (recordNow: boolean) => {
    if (recordNow) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      router.push({ pathname: '/capture', params: { autostart: '1' } });
    } else {
      router.push('/capture');
    }
  };

  return (
    <View style={styles.slot} pointerEvents="box-none">
      <Pressable
        onPress={() => openCapture(false)}
        onLongPress={() => openCapture(true)}
        delayLongPress={220}
        style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}
        accessibilityRole="button"
        accessibilityLabel="新增想法。長按直接錄音"
        accessibilityHint="長按會即刻開始錄音">
        <Icon name="plus" size={28} color="#fff" />
        {pending > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{pending > 99 ? '99+' : pending}</Text>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  slot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fab: {
    width: 58,
    height: 58,
    borderRadius: R.pill,
    backgroundColor: C.ink,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
    borderWidth: 4,
    borderColor: C.card,
    ...cardShadow,
    shadowOpacity: 0.28,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  fabPressed: { transform: [{ scale: 0.94 }] },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 20,
    height: 20,
    borderRadius: R.pill,
    backgroundColor: C.purple,
    borderWidth: 2,
    borderColor: C.card,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
});
