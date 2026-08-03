import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { C, R, S } from '@/theme/tokens';

/** 日曆上／下一個範圍；月份右邊用 chevron 展開／收合週／月 */
export function CalendarNav({
  label,
  expanded,
  onPrev,
  onNext,
  onLabelPress,
}: {
  label: string;
  /** 有傳就顯示展開 toggle（chevron-up／down） */
  expanded?: boolean;
  onPrev: () => void;
  onNext: () => void;
  onLabelPress?: () => void;
}) {
  return (
    <View style={styles.nav}>
      <Pressable
        onPress={onPrev}
        hitSlop={8}
        style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]}
        accessibilityRole="button"
        accessibilityLabel="上一段">
        <Icon name="arrow-left" size={18} color={C.text} />
      </Pressable>

      <Pressable
        onPress={onLabelPress}
        hitSlop={8}
        disabled={!onLabelPress}
        style={styles.labelWrap}
        accessibilityRole={onLabelPress ? 'button' : undefined}
        accessibilityLabel={
          expanded === undefined ? label : expanded ? '收合日曆' : '展開日曆'
        }>
        <Text style={styles.label}>{label}</Text>
        {expanded !== undefined ? (
          <Icon
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={C.textDim}
          />
        ) : null}
      </Pressable>

      <Pressable
        onPress={onNext}
        hitSlop={8}
        style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]}
        accessibilityRole="button"
        accessibilityLabel="下一段">
        <Icon name="arrow-right" size={18} color={C.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: S.lg,
    paddingBottom: S.sm,
  },
  btn: {
    width: 36,
    height: 36,
    borderRadius: R.pill,
    backgroundColor: C.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPressed: { opacity: 0.7, transform: [{ scale: 0.96 }] },
  labelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  label: { fontSize: 14, color: C.text, fontWeight: '600' },
});
