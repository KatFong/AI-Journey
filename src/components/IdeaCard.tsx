import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { archiveIdea, type IdeaWithUpdates } from '@/db/repo';
import { togglePlay } from '@/lib/audio';
import { agoLabel, formatDuration, relativeTime } from '@/lib/date';
import { invalidate } from '@/state/store';
import { C, R, S, cardShadow } from '@/theme/tokens';

type Props = {
  idea: IdeaWithUpdates;
  /** 「溫故知新」重新浮上嚟嘅舊卡 → 頂部加 ⟳ 標籤（PRD §5.1） */
  resurfaced?: boolean;
  onPress: () => void;
};

export function IdeaCard({ idea, resurfaced, onPress }: Props) {
  const log = idea.updates;

  const onLongPress = () => {
    Alert.alert(idea.title, undefined, [
      { text: '取消', style: 'cancel' },
      {
        text: '封存',
        style: 'destructive',
        onPress: () => {
          archiveIdea(idea.id);
          invalidate();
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
        <Text style={styles.resurface}>⟳ {agoLabel(idea.created_at)}</Text>
      ) : null}

      <View style={styles.metaRow}>
        {idea.audio_path ? (
          <Pressable
            onPress={() => togglePlay(idea.audio_path!)}
            hitSlop={8}
            style={styles.audioChip}
            accessibilityRole="button"
            accessibilityLabel="播放錄音">
            <Text style={styles.audioText}>
              ⏺ {formatDuration(idea.audio_ms ?? 0)}
            </Text>
          </Pressable>
        ) : null}
        <Text style={styles.time}>{relativeTime(idea.last_activity_at)}</Text>
      </View>

      <Text style={styles.title} numberOfLines={2}>
        {idea.title}
      </Text>

      {idea.body ? (
        <Text style={styles.body} numberOfLines={3}>
          {idea.body}
        </Text>
      ) : null}

      {log.length > 0 ? (
        <View style={styles.changelog}>
          <Text style={styles.changelogHead}>◷ {log.length} 次改動</Text>
          {log.slice(0, 2).map((u) => (
            <View key={u.id} style={styles.logRow}>
              {u.state === 'unread' ? <View style={styles.unreadDot} /> : null}
              <Text style={styles.logTitle} numberOfLines={1}>
                {u.title}
              </Text>
            </View>
          ))}
          {log.length > 2 ? (
            <Text style={styles.more}>再多 {log.length - 2} 條…</Text>
          ) : null}
        </View>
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
  resurface: {
    fontSize: 12,
    color: C.purple,
    marginBottom: S.sm,
    fontWeight: '600',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: S.sm,
    marginBottom: S.xs,
  },
  audioChip: {
    backgroundColor: C.subcard,
    borderRadius: R.pill,
    paddingHorizontal: S.sm,
    paddingVertical: 3,
  },
  audioText: { fontSize: 11, color: C.textDim },
  time: { fontSize: 12, color: C.textFaint },
  title: { fontSize: 17, fontWeight: '600', color: C.text, marginBottom: S.xs },
  body: { fontSize: 14, lineHeight: 21, color: C.textDim },
  changelog: {
    marginTop: S.md,
    backgroundColor: C.subcard,
    borderRadius: R.sub,
    padding: S.md,
    gap: 5,
  },
  changelogHead: { fontSize: 11, color: C.textFaint, marginBottom: 2 },
  logRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  unreadDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: C.purple },
  logTitle: { flex: 1, fontSize: 13, color: C.text },
  more: { fontSize: 12, color: C.textFaint, marginTop: 2 },
});
