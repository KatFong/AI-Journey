import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Dimensions,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ai, type MergeSuggestion } from '@/ai';
import { Icon } from '@/components/Icon';
import {
  PUSH_BATCH_LIMIT,
  createIdea,
  createTodo,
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

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');
const PACK_W = Math.min(200, SCREEN_W * 0.42);
const PACK_H = PACK_W * 1.45;

/** 用戶對某一張卡嘅最終決定（只存記憶體，去到結算先一次過 commit — PRD §5.5） */
type Decision = {
  suggestion: MergeSuggestion;
  action: MergeSuggestion['action'];
  target: IdeaWithUpdates | null;
};

type Phase = 'fan' | 'review' | 'done';

function actionLabel(action: MergeSuggestion['action'], low: boolean): string {
  if (action === 'create_todo') return '加入待辦';
  if (action === 'merge_into_idea') return low ? '併入知識卡 · 低信心' : '併入知識卡';
  return low ? '開新知識卡 · 低信心' : '開新知識卡';
}

function actionColors(action: MergeSuggestion['action']): { bg: string; fg: string } {
  if (action === 'create_todo') return { bg: '#FFF6E5', fg: C.warn };
  if (action === 'merge_into_idea') return { bg: C.purpleSoft, fg: C.purple };
  return { bg: C.greenSoft, fg: C.green };
}

/** 扇形位置：中間最大、左右微傾（2D only —— iOS 嘅 rotateY 會整出中間白條） */
function fanPose(i: number, n: number, remaining: boolean) {
  const visible = Math.min(n, 3);
  const slot = Math.min(i, visible - 1);
  const mid = Math.floor((visible - 1) / 2);
  const offset = slot - mid;
  const depth = Math.abs(offset);
  return {
    tx: offset * (remaining ? 42 : 72),
    ty: depth * 14,
    rotZ: offset * (remaining ? 4 : 8),
    scale: remaining ? 0.7 - depth * 0.05 : 1 - depth * 0.1,
    z: 10 + (visible - depth),
  };
}

export default function ReviewScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const version = useDbVersion();

  const [suggestions, setSuggestions] = useState<MergeSuggestion[] | null>(null);
  const [phase, setPhase] = useState<Phase>('fan');
  const [index, setIndex] = useState(0);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [cancelled, setCancelled] = useState(0);
  const [picking, setPicking] = useState(false);
  const [fanReady, setFanReady] = useState(false);
  const firstRun = useAsyncQuery(() => getFlag('seen_review_hint'), [], false);
  const remainingRef = useRef(0);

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
          kind: f.kind ?? 'thought',
          audio_path: f.audio_path,
          audio_ms: f.audio_ms,
        })),
        ideas,
      );
      setSuggestions(nextSuggestions);
      setPhase(nextSuggestions.length === 0 ? 'done' : 'fan');
      setFanReady(false);
      setIndex(0);
    })();
  }, [ideas]);

  // 保險：萬一最後一張 onSettled 冇触发，都顯示開始掣
  useEffect(() => {
    if (phase !== 'fan' || !suggestions?.length) return;
    const t = setTimeout(() => setFanReady(true), D.settle + suggestions.length * 90 + 200);
    return () => clearTimeout(t);
  }, [phase, suggestions]);

  const total = suggestions?.length ?? 0;
  const current = suggestions?.[index] ?? null;
  const remainingPacks = useMemo(
    () => (suggestions ? suggestions.slice(index) : []),
    [suggestions, index],
  );

  /* ------------------------------ Review 單卡動畫 ------------------------------ */

  const ty = useSharedValue(0);
  const tx = useSharedValue(0);
  const opacity = useSharedValue(1);
  const scale = useSharedValue(1);
  const rotate = useSharedValue(0);

  const pullToReview = useCallback(() => {
    if (reduced) {
      tx.value = 0;
      ty.value = 0;
      opacity.value = 1;
      scale.value = 1;
      rotate.value = 0;
      return;
    }
    // 由扇形中間位彈出到正面
    tx.value = 0;
    ty.value = 40;
    opacity.value = 0;
    scale.value = 0.78;
    rotate.value = -4;
    const ease = Easing.out(Easing.cubic);
    ty.value = withTiming(0, { duration: D.deal, easing: ease });
    opacity.value = withTiming(1, { duration: D.deal * 0.6 });
    scale.value = withSequence(
      withTiming(1.05, { duration: D.deal * 0.65, easing: ease }),
      withTiming(1, { duration: D.deal * 0.35 }),
    );
    rotate.value = withTiming(0, { duration: D.deal, easing: ease });
  }, [reduced, tx, ty, opacity, scale, rotate]);

  const startReview = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setPhase('review');
  }, []);

  useEffect(() => {
    if (phase === 'review' && current) pullToReview();
  }, [phase, index, current, pullToReview]);

  const cardStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { scale: scale.value },
      { rotate: `${rotate.value}deg` },
    ],
    opacity: opacity.value,
  }));

  const advance = useCallback(() => {
    setIndex((i) => i + 1);
  }, []);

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
      scale.value = withTiming(0.9, { duration: D.flyOut });
      ty.value = withTiming(dy, { duration: D.flyOut }, (finished) => {
        if (finished) runOnJS(after)();
      });
    },
    [reduced, opacity, ty, scale],
  );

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

  const cancel = useCallback(() => {
    if (!current) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setCancelled((n) => n + 1);
    flyAway('down', advance);
  }, [current, flyAway, advance]);

  const decisionsRef = useRef<Decision[]>([]);
  decisionsRef.current = decisions;

  const commit = useCallback(async () => {
    const finalDecisions = decisionsRef.current;
    for (const d of finalDecisions) {
      const s = d.suggestion;
      if (d.action === 'create_todo') {
        await createTodo({
          body: s.fragment.body,
          source_fragment_id: s.fragment.id,
        });
      } else if (d.action === 'merge_into_idea' && d.target) {
        await mergeIntoIdea({
          idea_id: d.target.id,
          merged_body:
            s.target?.id === d.target.id && s.merged_body
              ? s.merged_body
              : `${d.target.body.trim()}\n\n${s.fragment.body.trim()}`.trim(),
          changelog_title: s.changelog_title || s.fragment.body.slice(0, 24),
          changelog_body: s.fragment.body,
          source_fragment_id: s.fragment.id,
        });
      } else {
        const title =
          s.fragment.title.trim() ||
          s.changelog_title.trim() ||
          (await ai.titleFor(s.fragment.body));
        await createIdea({
          title,
          body: s.fragment.body,
          audio_path: s.fragment.audio_path ?? null,
          audio_ms: s.fragment.audio_ms ?? null,
        });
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
    setPhase('done');
  }, []);

  useEffect(() => {
    if (phase === 'review' && suggestions && index >= total) {
      void commit();
    }
  }, [phase, suggestions, index, total, commit]);

  /* ------------------------------ 畫面 ------------------------------ */

  if (!suggestions) {
    return (
      <View style={[styles.root, styles.center]}>
        <Text style={styles.loading}>分析緊…</Text>
        <Text style={styles.loadingSub}>睇下每條可以拼落邊張知識卡</Text>
      </View>
    );
  }

  if (phase === 'done') {
    const todoN = decisions.filter((d) => d.action === 'create_todo').length;
    const ideaN = decisions.length - todoN;
    return (
      <View style={[styles.root, styles.center, { paddingTop: insets.top }]}>
        <Text style={styles.doneTitle}>
          {decisions.length > 0 ? '整理完成' : '今次冇整理到嘢'}
        </Text>
        {ideaN > 0 ? <Text style={styles.doneSub}>{ideaN} 個入咗知識卡</Text> : null}
        {todoN > 0 ? <Text style={styles.doneSub}>{todoN} 個變成待辦</Text> : null}
        {cancelled > 0 ? (
          <Text style={styles.doneSub}>{cancelled} 個放返想法列表</Text>
        ) : null}
        {stillPending > 0 ? (
          <Text style={styles.doneSub}>仲有 {stillPending} 個未 Push</Text>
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

  // —— 扇形入場 ——
  if (phase === 'fan') {
    return (
      <View style={[styles.root, { paddingTop: insets.top + S.lg }]}>
        <Text style={styles.fanTitle}>{total} 張卡準備好</Text>
        <Text style={styles.fanSub}>由右下飛上嚟 · 之後逐張獨立確認</Text>

        <View style={styles.fanStage}>
          {suggestions.slice(0, 3).map((s, i) => (
            <FanPack
              key={s.fragment.id}
              suggestion={s}
              index={i}
              total={Math.min(total, 3)}
              reduced={!!reduced}
              onSettled={
                i === Math.min(total, 3) - 1
                  ? () => setFanReady(true)
                  : undefined
              }
            />
          ))}
        </View>

        <View style={[styles.fanFooter, { paddingBottom: insets.bottom + S.lg }]}>
          {fanReady || reduced ? (
            <Pressable style={styles.startBtn} onPress={startReview}>
              <Text style={styles.startBtnText}>開始抽卡</Text>
            </Pressable>
          ) : (
            <Text style={styles.fanWait}>飛緊上嚟…</Text>
          )}
        </View>
      </View>
    );
  }

  // —— 逐張 review ——
  if (!current) return <View style={styles.root} />;

  const low = current.confidence < 0.6;
  const colors = actionColors(current.action);
  const isMerge = current.action === 'merge_into_idea';
  const isTodo = current.action === 'create_todo';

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

      {/* 剩餘卡包喺背景扇形，提醒仲有幾多 */}
      {remainingPacks.length > 1 ? (
        <View style={styles.miniFan} pointerEvents="none">
          {remainingPacks.slice(1, 4).map((s, i) => {
            const pose = fanPose(i + 1, Math.min(remainingPacks.length, 4), true);
            return (
              <View
                key={s.fragment.id}
                style={[
                  styles.miniPack,
                  {
                    transform: [
                      { translateX: pose.tx },
                      { translateY: pose.ty },
                      { scale: pose.scale },
                      { rotate: `${pose.rotZ}deg` },
                    ],
                    zIndex: pose.z,
                  },
                ]}>
                <Text style={styles.miniPackText} numberOfLines={3}>
                  {s.fragment.body}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}

      <View style={styles.cardWrap}>
        <Animated.View style={[styles.card, cardStyle]}>
          <Pressable
            onPress={() => {
              if (!isTodo) setPicking(true);
            }}
            style={styles.cardInner}>
            <View style={[styles.actionTag, { backgroundColor: colors.bg }]}>
              <Text style={[styles.actionText, { color: colors.fg }]}>
                {actionLabel(current.action, low)}
              </Text>
            </View>

            <ScrollView style={styles.fragBodyWrap}>
              <Text style={styles.fragBody}>{current.fragment.body}</Text>
            </ScrollView>

            {isMerge && current.target ? (
              <View style={styles.targetBox}>
                <Text style={styles.targetLabel}>併入知識卡</Text>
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
                  {isTodo
                    ? current.rationale
                    : low
                      ? '唔太肯定，所以開新知識卡'
                      : current.rationale}
                </Text>
              </View>
            )}

            {!isTodo ? <Text style={styles.tapHint}>撳卡片改目標</Text> : null}
          </Pressable>
        </Animated.View>
      </View>

      <View style={[styles.actions, { paddingBottom: insets.bottom + S.lg }]}>
        <Pressable style={[styles.btn, styles.btnGhost]} onPress={cancel}>
          <Icon name="x" size={16} color={C.textDim} />
          <Text style={styles.btnGhostText}>放返列表</Text>
        </Pressable>
        <Pressable style={[styles.btn, styles.btnSolid]} onPress={() => confirm()}>
          <Icon name="check" size={16} color="#fff" />
          <Text style={styles.btnSolidText}>確認</Text>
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
            <Text style={styles.sheetRowText}>開一張新知識卡</Text>
          </Pressable>
          <Pressable
            style={styles.sheetRow}
            onPress={() => {
              setPicking(false);
              confirm({ action: 'create_todo', target: null });
            }}>
            <Text style={styles.sheetRowText}>變成待辦</Text>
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

/* ------------------------------ 扇形卡包 ------------------------------ */

function FanPack({
  suggestion,
  index,
  total,
  reduced,
  onSettled,
}: {
  suggestion: MergeSuggestion;
  index: number;
  total: number;
  reduced: boolean;
  onSettled?: () => void;
}) {
  const pose = fanPose(index, total, false);
  // 由右下飛入（相對畫面中心）
  const svTx = useSharedValue(SCREEN_W * 0.45);
  const svTy = useSharedValue(SCREEN_H * 0.4);
  const svScale = useSharedValue(0.5);
  const svRotZ = useSharedValue(14);
  const svOp = useSharedValue(0);

  useEffect(() => {
    const delay = reduced ? 0 : index * 100;
    const ease = Easing.out(Easing.cubic);
    if (reduced) {
      svTx.value = pose.tx;
      svTy.value = pose.ty;
      svScale.value = pose.scale;
      svRotZ.value = pose.rotZ;
      svOp.value = 1;
      onSettled?.();
      return;
    }
    svOp.value = withDelay(delay, withTiming(1, { duration: 200 }));
    svTx.value = withDelay(delay, withTiming(pose.tx, { duration: D.settle, easing: ease }));
    svTy.value = withDelay(
      delay,
      withTiming(pose.ty, { duration: D.settle, easing: ease }, (finished) => {
        if (finished && onSettled) runOnJS(onSettled)();
      }),
    );
    svScale.value = withDelay(
      delay,
      withSequence(
        withTiming(pose.scale * 1.05, { duration: D.settle * 0.7, easing: ease }),
        withTiming(pose.scale, { duration: D.settle * 0.3 }),
      ),
    );
    svRotZ.value = withDelay(delay, withTiming(pose.rotZ, { duration: D.settle, easing: ease }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const style = useAnimatedStyle(() => ({
    opacity: svOp.value,
    zIndex: pose.z,
    transform: [
      { translateX: svTx.value },
      { translateY: svTy.value },
      { rotate: `${svRotZ.value}deg` },
      { scale: svScale.value },
    ],
  }));

  const colors = actionColors(suggestion.action);
  const preview = suggestion.fragment.body.trim() || '（空白）';

  return (
    <Animated.View style={[styles.pack, style]}>
      <View style={[styles.packAccent, { backgroundColor: colors.fg }]} />
      <Text style={[styles.packTag, { color: colors.fg }]}>
        {suggestion.action === 'create_todo'
          ? '待辦'
          : suggestion.action === 'merge_into_idea'
            ? '併入'
            : '新卡'}
      </Text>
      <Text style={styles.packBody} numberOfLines={6}>
        {preview}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  center: { alignItems: 'center', justifyContent: 'center', gap: S.sm },
  loading: { color: C.textDim, fontSize: 15 },
  loadingSub: { color: C.textFaint, fontSize: 13 },

  fanTitle: {
    textAlign: 'center',
    fontSize: 22,
    fontWeight: '700',
    color: C.text,
    marginTop: S.md,
  },
  fanSub: {
    textAlign: 'center',
    fontSize: 13,
    color: C.textDim,
    marginTop: S.xs,
  },
  fanStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  pack: {
    position: 'absolute',
    width: PACK_W,
    height: PACK_H,
    marginLeft: -PACK_W / 2,
    marginTop: -PACK_H / 2,
    left: '50%',
    top: '50%',
    backgroundColor: C.card,
    borderRadius: 18,
    padding: S.md,
    ...cardShadow,
    shadowOpacity: 0.16,
    shadowRadius: 18,
  },
  packAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 5,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
  },
  packTag: {
    fontSize: 11,
    fontWeight: '700',
    marginBottom: S.sm,
    marginTop: 4,
  },
  packBody: {
    fontSize: 14,
    lineHeight: 20,
    color: C.text,
    fontWeight: '500',
  },
  fanFooter: { alignItems: 'center', paddingHorizontal: S.xl },
  fanWait: { color: C.textFaint, fontSize: 13, paddingVertical: 14 },
  startBtn: {
    backgroundColor: C.ink,
    borderRadius: R.pill,
    paddingHorizontal: 40,
    paddingVertical: 14,
    minWidth: 200,
    alignItems: 'center',
  },
  startBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },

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

  miniFan: {
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: S.sm,
  },
  miniPack: {
    position: 'absolute',
    width: 72,
    height: 48,
    backgroundColor: C.card,
    borderRadius: 10,
    padding: 6,
    ...cardShadow,
    opacity: 0.55,
  },
  miniPackText: { fontSize: 8, lineHeight: 11, color: C.textDim },

  cardWrap: { flex: 1, justifyContent: 'center', paddingHorizontal: S.xl },
  card: {
    backgroundColor: C.card,
    borderRadius: 24,
    ...cardShadow,
    shadowOpacity: 0.14,
    shadowRadius: 28,
  },
  cardInner: { padding: S.xl, gap: S.md },
  actionTag: {
    alignSelf: 'flex-start',
    borderRadius: R.pill,
    paddingHorizontal: S.md,
    paddingVertical: 5,
  },
  actionText: { fontSize: 12, fontWeight: '700' },
  fragBodyWrap: { maxHeight: 180 },
  fragBody: { fontSize: 17, lineHeight: 26, color: C.text, fontWeight: '500' },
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

  actions: {
    flexDirection: 'row',
    gap: S.md,
    paddingHorizontal: S.xl,
    paddingTop: S.lg,
  },
  btn: {
    flex: 1,
    borderRadius: R.pill,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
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
  sheetRow: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.hairline,
  },
  sheetRowText: { fontSize: 15, color: C.text },
});
