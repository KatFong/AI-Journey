import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ai, type MergeSuggestion } from '@/ai';
import {
  PUSH_BATCH_LIMIT,
  addUpdate,
  createIdea,
  getFlag,
  inboxCount,
  listAllIdeas,
  listInbox,
  markFragmentPushed,
  mergeIntoIdea,
  recordDecision,
  setFlag,
  type IdeaWithUpdates,
} from '@/db/repo';
import { invalidate, useDbVersion } from '@/state/store';
import { useAsyncQuery } from '@/state/useAsyncQuery';
import { C, D, R, S, cardShadow } from '@/theme/tokens';

/** 用戶對某一張卡嘅最終決定（只存記憶體，去到結算先一次過 commit — PRD §5.5） */
type Decision = {
  suggestion: MergeSuggestion;
  action: 'merge_into_idea' | 'create_idea';
  target: IdeaWithUpdates | null;
};

export default function ReviewScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const version = useDbVersion();

  const [suggestions, setSuggestions] = useState<MergeSuggestion[] | null>(null);
  const [index, setIndex] = useState(0);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [cancelled, setCancelled] = useState(0);
  const [picking, setPicking] = useState(false);
  const [done, setDone] = useState(false);
  const firstRun = useAsyncQuery(() => getFlag('seen_review_hint'), [], false);
  const remainingRef = useRef(0);

  // 第一次 Push 先解釋一次呢個流程係乜（PRD §5.5）
  useEffect(() => {
    if (firstRun) {
      void (async () => {
        await setFlag('seen_review_hint', true);
      })();
    }
  }, [firstRun]);

  const ideas = useAsyncQuery(() => listAllIdeas(), [version], [] as IdeaWithUpdates[]);
  const stillPending = useAsyncQuery(() => inboxCount(), [version], 0);

  useEffect(() => {
    void (async () => {
      const inbox = await listInbox();
      remainingRef.current = Math.max(0, inbox.length - PUSH_BATCH_LIMIT);
      const batch = inbox.slice(0, PUSH_BATCH_LIMIT);
      const nextSuggestions = await ai.suggestMerges(
        batch.map((f) => ({
          id: f.id,
          title: f.title,
          body: f.body,
          audio_path: f.audio_path,
          audio_ms: f.audio_ms,
        })),
        ideas,
      );
      setSuggestions(nextSuggestions);
    })();
  }, [ideas]);

  const total = suggestions?.length ?? 0;
  const current = suggestions?.[index] ?? null;

  /* ------------------------------ 動畫 ------------------------------ */

  const ty = useSharedValue(0);
  const opacity = useSharedValue(1);
  const scale = useSharedValue(1);

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: ty.value }, { scale: scale.value }],
    opacity: opacity.value,
  }));

  const advance = useCallback(() => {
    setIndex((i) => i + 1);
    ty.value = reduced ? 0 : 40;
    opacity.value = 0;
    scale.value = reduced ? 1 : 0.94;
    const dur = reduced ? D.reduced : D.next;
    ty.value = withTiming(0, { duration: dur });
    opacity.value = withTiming(1, { duration: dur });
    scale.value = withTiming(1, { duration: dur });
  }, [reduced, ty, opacity, scale]);

  const flyAway = useCallback(
    (direction: 'up' | 'down', after: () => void) => {
      if (reduced) {
        opacity.value = withTiming(0, { duration: D.reduced }, (f) => {
          if (f) runOnJS(after)();
        });
        return;
      }
      const dy = direction === 'up' ? -700 : 700;
      opacity.value = withTiming(0, { duration: D.flyOut });
      ty.value = withTiming(dy, { duration: D.flyOut }, (finished) => {
        if (finished) runOnJS(after)();
      });
    },
    [reduced, opacity, ty],
  );

  /* ------------------------------ 操作 ------------------------------ */

  const confirm = useCallback(
    (override?: { action: Decision['action']; target: IdeaWithUpdates | null }) => {
      if (!current) return;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const decision: Decision = {
        suggestion: current,
        action: override?.action ?? current.action,
        target: override ? override.target : current.target,
      };
      setDecisions((d) => [...d, decision]);
      flyAway('up', advance);
    },
    [current, flyAway, advance],
  );

  /** Cancel ＝ 唔接受呢個安排 → fragment 原封不動留喺紀錄區（PRD §5.5） */
  const cancel = useCallback(() => {
    if (!current) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setCancelled((n) => n + 1);
    flyAway('down', advance);
  }, [current, flyAway, advance]);

  /* ------------------------------ 結算 ------------------------------ */

  const commit = useCallback(async () => {
    for (const d of decisions) {
      const s = d.suggestion;
      if (d.action === 'merge_into_idea' && d.target) {
        await mergeIntoIdea({
          idea_id: d.target.id,
          merged_body:
            s.target?.id === d.target.id && s.merged_body
              ? s.merged_body
              : `${d.target.body.trim()}\n\n${s.fragment.body.trim()}`.trim(),
          changelog_title: s.changelog_title || s.fragment.title,
          changelog_body: s.fragment.body,
          source_fragment_id: s.fragment.id,
        });
      } else {
        const id = await createIdea({
          title: s.fragment.title || s.changelog_title,
          body: s.fragment.body,
          audio_path: s.fragment.audio_path ?? null,
          audio_ms: s.fragment.audio_ms ?? null,
        });
        void addUpdate;
        void id;
      }
      await recordDecision({
        fragment_id: s.fragment.id,
        suggested_action: s.action,
        suggested_target_id: s.target?.id ?? null,
        confidence: s.confidence,
        final_action: d.action,
        final_target_id: d.target?.id ?? null,
      });
      await markFragmentPushed(s.fragment.id);
    }
    invalidate();
    setDone(true);
  }, [decisions]);

  useEffect(() => {
    if (suggestions && index >= total && !done) void commit();
  }, [suggestions, index, total, done, commit]);

  /* ------------------------------ 畫面 ------------------------------ */

  if (!suggestions) {
    return (
      <View style={[styles.root, styles.center]}>
        <Text style={styles.loading}>分析緊…</Text>
      </View>
    );
  }

  if (done) {
    return (
      <View style={[styles.root, styles.center, { paddingTop: insets.top }]}>
        <Text style={styles.doneTitle}>
          {decisions.length > 0 ? `${decisions.length} 個想法已整理` : '今次冇整理到嘢'}
        </Text>
        {cancelled > 0 ? (
          <Text style={styles.doneSub}>{cancelled} 個放返紀錄區</Text>
        ) : null}
        {stillPending > 0 ? (
          <Text style={styles.doneSub}>紀錄區仲有 {stillPending} 個</Text>
        ) : null}

        <View style={styles.doneActions}>
          {stillPending > 0 ? (
            <Pressable
              style={[styles.doneBtn, styles.doneBtnDark]}
              onPress={() => router.replace('/review')}>
              <Text style={styles.doneBtnDarkText}>繼續 Push 下一批</Text>
            </Pressable>
          ) : null}
          <Pressable style={styles.doneBtn} onPress={() => router.dismissAll()}>
            <Text style={styles.doneBtnText}>完成</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (!current) return <View style={styles.root} />;

  const isMerge = current.action === 'merge_into_idea';
  const low = current.confidence < 0.6;

  return (
    <View style={[styles.root, { paddingTop: insets.top + S.lg }]}>
      <View style={styles.progressRow}>
        <View style={styles.dots}>
          {suggestions.map((_, i) => (
            <View
              key={i}
              style={[
                styles.dot,
                i < index && styles.dotDone,
                i === index && styles.dotCurrent,
              ]}
            />
          ))}
        </View>
        <Text style={styles.counter}>
          {index + 1}/{total}
        </Text>
      </View>

      {firstRun ? (
        <Text style={styles.firstRunHint}>AI 幫你搵到相關嘅舊想法，你話事併唔併。</Text>
      ) : null}

      {remainingRef.current > 0 ? (
        <Text style={styles.batchHint}>
          今次處理 {total} 個，紀錄區仲有 {remainingRef.current} 個
        </Text>
      ) : null}

      <View style={styles.cardWrap}>
        <Animated.View style={[styles.card, cardStyle]}>
          <Pressable onPress={() => setPicking(true)} style={styles.cardInner}>
            <View
              style={[
                styles.actionTag,
                { backgroundColor: isMerge ? C.purpleSoft : C.greenSoft },
              ]}>
              <Text style={[styles.actionText, { color: isMerge ? C.purple : C.green }]}>
                {isMerge ? '併入現有想法' : '開新想法卡'}
                {low ? ' ⚠️' : ''}
              </Text>
            </View>

            <Text style={styles.fragTitle}>{current.fragment.title || '未命名想法'}</Text>
            <ScrollView style={styles.fragBodyWrap}>
              <Text style={styles.fragBody}>{current.fragment.body}</Text>
            </ScrollView>

            {isMerge && current.target ? (
              <View style={styles.targetBox}>
                <Text style={styles.targetLabel}>↓ 併入</Text>
                <Text style={styles.targetTitle} numberOfLines={1}>
                  《{current.target.title}》
                </Text>
                <Text style={styles.rationale}>{current.rationale}</Text>
                <Text style={styles.diffLabel}>改寫後嘅卡面：</Text>
                <Text style={styles.diffBody} numberOfLines={4}>
                  {current.merged_body}
                </Text>
              </View>
            ) : (
              <View style={styles.targetBox}>
                <Text style={styles.rationale}>
                  {low ? '唔太肯定，所以開新卡' : current.rationale}
                </Text>
              </View>
            )}

            <Text style={styles.tapHint}>撳卡片改目標</Text>
          </Pressable>
        </Animated.View>
      </View>

      <View style={[styles.actions, { paddingBottom: insets.bottom + S.lg }]}>
        <Pressable style={[styles.btn, styles.btnGhost]} onPress={cancel}>
          <Text style={styles.btnGhostText}>✕ 放返紀錄區</Text>
        </Pressable>
        <Pressable style={[styles.btn, styles.btnSolid]} onPress={() => confirm()}>
          <Text style={styles.btnSolidText}>✓ 確認</Text>
        </Pressable>
      </View>

      <Modal visible={picking} animationType="slide" transparent onRequestClose={() => setPicking(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setPicking(false)}>
          <View />
        </Pressable>
        <View style={[styles.sheet, { paddingBottom: insets.bottom + S.lg }]}>
          <Text style={styles.sheetTitle}>改目標</Text>
          <Pressable
            style={styles.sheetRow}
            onPress={() => {
              setPicking(false);
              confirm({ action: 'create_idea', target: null });
            }}>
            <Text style={styles.sheetRowText}>開一張新想法卡</Text>
          </Pressable>
          <ScrollView style={{ maxHeight: 320 }}>
            {ideas.map((i) => (
              <Pressable
                key={i.id}
                style={styles.sheetRow}
                onPress={() => {
                  setPicking(false);
                  confirm({ action: 'merge_into_idea', target: i });
                }}>
                <Text style={styles.sheetRowText} numberOfLines={1}>
                  併入《{i.title}》
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  center: { alignItems: 'center', justifyContent: 'center', gap: S.sm },
  loading: { color: C.textDim, fontSize: 15 },

  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: S.md,
    paddingHorizontal: S.lg,
  },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.hairline },
  dotDone: { backgroundColor: C.textFaint },
  dotCurrent: { backgroundColor: C.ink, width: 9, height: 9, borderRadius: 5 },
  counter: { fontSize: 12, color: C.textFaint },
  batchHint: { textAlign: 'center', fontSize: 12, color: C.textFaint, marginTop: S.sm },
  firstRunHint: {
    textAlign: 'center',
    fontSize: 13,
    color: C.purple,
    marginTop: S.md,
    paddingHorizontal: S.xl,
  },

  cardWrap: { flex: 1, justifyContent: 'center', paddingHorizontal: S.xl },
  card: {
    backgroundColor: C.card,
    borderRadius: 24,
    ...cardShadow,
    shadowOpacity: 0.12,
    shadowRadius: 24,
  },
  cardInner: { padding: S.xl, gap: S.md },
  actionTag: {
    alignSelf: 'flex-start',
    borderRadius: R.pill,
    paddingHorizontal: S.md,
    paddingVertical: 5,
  },
  actionText: { fontSize: 12, fontWeight: '700' },
  fragTitle: { fontSize: 20, fontWeight: '700', color: C.text },
  fragBodyWrap: { maxHeight: 140 },
  fragBody: { fontSize: 15, lineHeight: 22, color: C.textDim },
  targetBox: {
    backgroundColor: C.subcard,
    borderRadius: R.sub,
    padding: S.md,
    gap: 4,
  },
  targetLabel: { fontSize: 11, color: C.textFaint },
  targetTitle: { fontSize: 15, fontWeight: '600', color: C.text },
  rationale: { fontSize: 13, color: C.textDim },
  diffLabel: { fontSize: 11, color: C.textFaint, marginTop: S.sm },
  diffBody: { fontSize: 13, lineHeight: 19, color: C.text },
  tapHint: { fontSize: 11, color: C.textFaint, textAlign: 'center' },

  actions: { flexDirection: 'row', gap: S.md, paddingHorizontal: S.xl, paddingTop: S.lg },
  btn: { flex: 1, borderRadius: R.pill, paddingVertical: 14, alignItems: 'center' },
  btnGhost: { backgroundColor: C.card },
  btnGhostText: { color: C.textDim, fontSize: 15, fontWeight: '600' },
  btnSolid: { backgroundColor: C.ink },
  btnSolidText: { color: '#fff', fontSize: 15, fontWeight: '600' },

  doneTitle: { fontSize: 22, fontWeight: '700', color: C.text },
  doneSub: { fontSize: 14, color: C.textDim },
  doneActions: { marginTop: S.xl, gap: S.md, alignSelf: 'stretch', paddingHorizontal: S.xl },
  doneBtn: { borderRadius: R.pill, paddingVertical: 14, alignItems: 'center', backgroundColor: C.card },
  doneBtnText: { color: C.textDim, fontSize: 15, fontWeight: '600' },
  doneBtnDark: { backgroundColor: C.ink },
  doneBtnDarkText: { color: '#fff', fontSize: 15, fontWeight: '600' },

  sheetBackdrop: { flex: 1, backgroundColor: C.overlay },
  sheet: {
    backgroundColor: C.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: S.lg,
    paddingTop: S.lg,
  },
  sheetTitle: { fontSize: 16, fontWeight: '700', color: C.text, marginBottom: S.sm },
  sheetRow: { paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.hairline },
  sheetRowText: { fontSize: 15, color: C.text },
});
