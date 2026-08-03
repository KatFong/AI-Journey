import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import type { ThoughtEntry } from '@/db/repo';
import { relativeTime } from '@/lib/date';
import { C, F, R, S, cardShadow } from '@/theme/tokens';

/** 知識卡從上方透出嘅高度 */
const WRAP_PEEK = 30;
/** 知識卡相對想法卡：左邊貼近、右邊多縮 → 視覺上偏左上方包住 */
const WRAP_INSET_LEFT = 6;
const WRAP_INSET_RIGHT = 18;

function isMostlyLatin(text: string): boolean {
  const letters = text.replace(/\s+/g, '');
  if (!letters) return false;
  const latin = letters.match(/[A-Za-z]/g)?.join('').length ?? 0;
  return latin / letters.length > 0.55;
}

function thoughtText(t: ThoughtEntry): string {
  return t.body.trim() || t.title;
}

export type ThoughtGroup = {
  idea_id: string;
  knowledge_title: string;
  /** 當日淨係新建、未有 update */
  isNewKnowledge: boolean;
  thoughts: ThoughtEntry[];
};

/** 同一知識卡合併成一組（保持首次出現次序） */
export function groupThoughtsByKnowledge(items: ThoughtEntry[]): ThoughtGroup[] {
  const map = new Map<string, ThoughtEntry[]>();
  const order: string[] = [];
  for (const t of items) {
    if (!map.has(t.idea_id)) {
      order.push(t.idea_id);
      map.set(t.idea_id, []);
    }
    map.get(t.idea_id)!.push(t);
  }
  return order.map((id) => {
    const all = map.get(id)!;
    const updates = all.filter((t) => t.kind === 'update');
    const display = (updates.length > 0 ? updates : all).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
    return {
      idea_id: id,
      knowledge_title: all[0].knowledge_title,
      isNewKnowledge: updates.length === 0,
      thoughts: display,
    };
  });
}

type Props = {
  group: ThoughtGroup;
  /** 撳知識卡 title（或新建卡本身）→ 打開該張知識卡 */
  onPressKnowledge: () => void;
};

/**
 * 「我」timeline：知識卡喺**左上方**包住下面嘅想法。
 * 同一知識卡嘅想法合併；時間在字左邊。
 * 撳知識卡 title 打開知識卡。
 */
export function ThoughtCard({ group, onPressKnowledge }: Props) {
  const showWrap = !group.isNewKnowledge;

  return (
    <View style={[styles.wrap, showWrap && { paddingTop: WRAP_PEEK }]}>
      {/* 知識卡層：title 可撳打開知識卡 */}
      {showWrap ? (
        <Pressable
          onPress={onPressKnowledge}
          style={({ pressed }) => [styles.knowledgeSheet, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`打開知識卡：${group.knowledge_title}`}>
          <View style={styles.knowledgeTitleRow}>
            <Icon name="layers" size={11} color={C.textFaint} />
            <Text style={styles.knowledgeTitle} numberOfLines={1}>
              {group.knowledge_title}
            </Text>
          </View>
        </Pressable>
      ) : null}

      <Pressable
        onPress={onPressKnowledge}
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`${group.knowledge_title}，${group.thoughts.length} 條想法`}>
        {group.thoughts.map((t, i) => {
          const content = thoughtText(t);
          const bodyFont = isMostlyLatin(content) ? F.serif : F.sans;
          return (
            <View key={t.id} style={[styles.row, i > 0 && styles.rowGap]}>
              <Text style={styles.time}>{relativeTime(t.created_at)}</Text>
              <Text
                style={[styles.body, bodyFont ? { fontFamily: bodyFont } : null]}
                numberOfLines={4}>
                {content}
              </Text>
            </View>
          );
        })}
      </Pressable>
    </View>
  );
}

/** Profile 用：items → 合併後嘅 ThoughtCard 列表 */
export function useThoughtGroups(items: ThoughtEntry[]): ThoughtGroup[] {
  return useMemo(() => groupThoughtsByKnowledge(items), [items]);
}

const styles = StyleSheet.create({
  wrap: {
    position: 'relative',
    marginBottom: S.md,
  },
  knowledgeSheet: {
    position: 'absolute',
    top: 0,
    left: S.lg + WRAP_INSET_LEFT,
    right: S.lg + WRAP_INSET_RIGHT,
    height: WRAP_PEEK + 40,
    backgroundColor: C.card,
    borderRadius: R.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.hairline,
    paddingHorizontal: S.md,
    paddingTop: 8,
    alignItems: 'flex-start',
    zIndex: 1,
    ...cardShadow,
    shadowOpacity: 0.03,
  },
  knowledgeTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: '100%',
  },
  knowledgeTitle: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
    color: C.textFaint,
    textAlign: 'left',
  },
  card: {
    zIndex: 2,
    backgroundColor: C.card,
    borderRadius: R.card,
    padding: S.lg,
    marginHorizontal: S.lg,
    ...cardShadow,
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.995 }] },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: S.md,
  },
  rowGap: {
    marginTop: S.md,
    paddingTop: S.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.hairline,
  },
  time: {
    width: 44,
    fontSize: 12,
    lineHeight: 22,
    color: C.textFaint,
    fontVariant: ['tabular-nums'],
  },
  body: {
    flex: 1,
    fontSize: 15,
    lineHeight: 22,
    color: C.text,
  },
});
