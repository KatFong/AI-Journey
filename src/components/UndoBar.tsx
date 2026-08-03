import { useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  clearUndo,
  getUndoEntry,
  performUndo,
  subscribeUndo,
} from '@/state/undo';
import { invalidate } from '@/state/store';
import { C, R, S } from '@/theme/tokens';

/** 刪除後頂部復原 bar */
export function UndoBar() {
  const insets = useSafeAreaInsets();
  const entry = useSyncExternalStore(subscribeUndo, getUndoEntry, () => null);

  if (!entry) return null;

  return (
    <View
      style={[styles.wrap, { paddingTop: insets.top + 6 }]}
      accessibilityLiveRegion="polite">
      <View style={styles.bar}>
        <Text style={styles.message} numberOfLines={1}>
          {entry.message}
        </Text>
        <Pressable
          onPress={async () => {
            await performUndo();
            invalidate();
          }}
          hitSlop={8}
          style={styles.undoBtn}
          accessibilityRole="button"
          accessibilityLabel="復原">
          <Text style={styles.undoText}>復原</Text>
        </Pressable>
        <Pressable onPress={clearUndo} hitSlop={8} accessibilityLabel="關閉">
          <Text style={styles.dismiss}>✕</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 200,
    paddingHorizontal: S.md,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: C.ink,
    borderRadius: R.sub,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  message: { flex: 1, color: '#fff', fontSize: 13, fontWeight: '500' },
  undoBtn: {
    backgroundColor: '#fff',
    borderRadius: R.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  undoText: { color: C.ink, fontSize: 13, fontWeight: '700' },
  dismiss: { color: 'rgba(255,255,255,0.55)', fontSize: 14, paddingHorizontal: 2 },
});
