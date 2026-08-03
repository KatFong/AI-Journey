import { useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  aiDebugEnabled,
  formatAiUsageLine,
  getAiUsageSnapshot,
  subscribeAiUsage,
} from '@/ai/usageDebug';
import { C, S } from '@/theme/tokens';

/**
 * Debug header 一行：入／出 · 港幣。冇 popup。
 * 掛喺 root，各頁共用。
 */
export function AiDebugHeader() {
  const insets = useSafeAreaInsets();
  const snap = useSyncExternalStore(subscribeAiUsage, getAiUsageSnapshot, () => null);

  if (!aiDebugEnabled() || !snap) return null;

  return (
    <View
      pointerEvents="none"
      style={[styles.wrap, { paddingTop: insets.top + 2 }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Text style={styles.line} numberOfLines={1}>
        {formatAiUsageLine(snap)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    alignItems: 'center',
    paddingHorizontal: S.lg,
  },
  line: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    color: C.textFaint,
    backgroundColor: 'rgba(255,255,255,0.92)',
    overflow: 'hidden',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
  },
});
