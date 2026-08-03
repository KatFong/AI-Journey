import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { archiveIdea, unarchiveIdea, type IdeaWithUpdates } from '@/db/repo';
import { togglePlay } from '@/lib/audio';
import { agoLabel, formatDuration, relativeTime } from '@/lib/date';
import { invalidate } from '@/state/store';
import { offerUndo } from '@/state/undo';
import { C, F, R, S, cardShadow } from '@/theme/tokens';

/** 主要係拉丁字 → 用系統 serif；中文／夾雜用系統 sans（PRD §5） */
function isMostlyLatin(text: string): boolean {
  const letters = text.replace(/\s+/g, '');
  if (!letters) return false;
  const latin = letters.match(/[A-Za-z]/g)?.join('').length ?? 0;
  return latin / letters.length > 0.55;
}

type Props = {
  idea: IdeaWithUpdates;
  /** 「溫故知新」重新浮上嚟嘅舊卡 → 頂部加 ⟳ 標籤（PRD §5.1） */
  resurfaced?: boolean;
  onPress: () => void;
};

/** 知識卡 —— Home／想法 tab 用。Change／想法 timeline 喺「我」用 ThoughtCard。 */
export function IdeaCard({ idea, resurfaced, onPress }: Props) {
  const bodyFont = isMostlyLatin(idea.body) ? F.serif : F.sans;

  const onLongPress = () => {
    Alert.alert(idea.title, undefined, [
      { text: '取消', style: 'cancel' },
      {
        text: '封存',
        style: 'destructive',
        onPress: () => {
          void archiveIdea(idea.id).then(() => {
            invalidate();
            offerUndo({
              message: '已封存知識卡',
              undo: async () => {
                await unarchiveIdea(idea.id);
              },
            });
          });
        },
      },
    ]);
  };

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={400}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={idea.title}>
      {resurfaced ? (
        <View style={styles.resurfaceRow}>
          <Icon name="refresh-cw" size={12} color={C.purple} />
          <Text style={styles.resurface}>{agoLabel(idea.created_at)}</Text>
        </View>
      ) : null}

      <View style={styles.header}>
        <Text style={styles.title} numberOfLines={2} ellipsizeMode="tail">
          {idea.title}
        </Text>
        <Text style={styles.time}>{relativeTime(idea.last_activity_at)}</Text>
      </View>

      {idea.body ? (
        <Text
          style={[styles.body, bodyFont ? { fontFamily: bodyFont } : null]}
          numberOfLines={3}>
          {idea.body}
        </Text>
      ) : null}

      {idea.audio_path ? (
        <Pressable
          onPress={() => togglePlay(idea.audio_path!)}
          hitSlop={8}
          style={styles.audioChip}
          accessibilityRole="button"
          accessibilityLabel="播放錄音">
          <Icon name="mic" size={11} color={C.textDim} />
          <Text style={styles.audioText}>{formatDuration(idea.audio_ms ?? 0)}</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: C.card,
    borderRadius: R.card,
    padding: S.lg,
    marginHorizontal: S.lg,
    marginBottom: S.md,
    ...cardShadow,
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.995 }] },
  resurfaceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: S.sm,
  },
  resurface: {
    fontSize: 12,
    color: C.purple,
    fontWeight: '600',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: S.sm,
    marginBottom: S.xs,
  },
  title: {
    flex: 1,
    fontSize: 17,
    fontWeight: '600',
    color: C.text,
    lineHeight: 24,
  },
  time: {
    fontSize: 12,
    lineHeight: 24,
    color: C.textFaint,
    flexShrink: 0,
  },
  body: { fontSize: 14, lineHeight: 21, color: C.textDim },
  audioChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: S.sm,
    backgroundColor: C.subcard,
    borderRadius: R.pill,
    paddingHorizontal: S.sm,
    paddingVertical: 3,
  },
  audioText: { fontSize: 11, color: C.textDim },
});
