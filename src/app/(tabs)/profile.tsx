import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
  Keyboard,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { CalendarNav } from '@/components/CalendarNav';
import { DismissKeyboard } from '@/components/DismissKeyboard';
import { ThoughtCard, useThoughtGroups } from '@/components/ThoughtCard';
import {
  datesWithActivity,
  exportCapturesJson,
  inboxCount,
  listThoughtsForDate,
  overrideRate,
  type ThoughtEntry,
} from '@/db/repo';
import {
  WEEKDAY_ZH,
  addDays,
  addMonths,
  dayOfMonth,
  endOfMonth,
  isToday,
  monthGrid,
  monthLabel,
  startOfMonth,
  startOfWeek,
  toLocalDate,
  weekDates,
} from '@/lib/date';
import {
  applyRwaImport,
  parseRwaImport,
  summarizeImport,
  templateJson,
} from '@/lib/rwaImport';
import { invalidate, useDbVersion } from '@/state/store';
import { useAsyncQuery } from '@/state/useAsyncQuery';
import { syncConfigured, syncNow } from '@/sync';
import { C, R, S } from '@/theme/tokens';

/** 日記式視圖（PRD §5.1b）—— 按日睇**想法** timeline；知識卡 title 包住每條想法。首頁先係知識卡 feed。 */
export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const version = useDbVersion();

  const [selected, setSelected] = useState(() => toLocalDate());
  const [expanded, setExpanded] = useState(false);
  const [anchor, setAnchor] = useState(() => toLocalDate());
  const [syncBusy, setSyncBusy] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importDraft, setImportDraft] = useState('');

  const days = useMemo(
    () => (expanded ? monthGrid(anchor) : weekDates(startOfWeek(anchor))),
    [anchor, expanded],
  );
  const range = useMemo(
    () =>
      expanded
        ? ([startOfMonth(anchor), endOfMonth(anchor)] as const)
        : ([weekDates(startOfWeek(anchor))[0], weekDates(startOfWeek(anchor))[6]] as const),
    [anchor, expanded],
  );
  const marked = useAsyncQuery(() => datesWithActivity(range[0], range[1]), [range, version], new Set());
  const items = useAsyncQuery(
    () => listThoughtsForDate(selected),
    [selected, version],
    [] as ThoughtEntry[],
  );
  const groups = useThoughtGroups(items);
  const stats = useAsyncQuery(async () => {
    const [{ total, overrode }, inbox] = await Promise.all([overrideRate(), inboxCount()]);
    return {
      decisions: total,
      overrideRate: total === 0 ? null : Math.round((overrode / total) * 100),
      inbox,
    };
  }, [version], { decisions: 0, overrideRate: null as number | null, inbox: 0 });

  const shift = (dir: -1 | 1) =>
    setAnchor(expanded ? addMonths(anchor, dir) : addDays(anchor, dir * 7));

  const exportTranscripts = async () => {
    const json = await exportCapturesJson();
    if (json === '[]') {
      Alert.alert('未有逐字稿', '錄幾段先再匯出。');
      return;
    }
    await Share.share({ message: json });
  };

  const shareImportTemplate = async () => {
    await Share.share({
      message: templateJson(),
      title: 'rwa-import-template.json',
    });
  };

  const runImportText = async (raw: string) => {
    const parsed = parseRwaImport(raw);
    const result = await applyRwaImport(parsed);
    invalidate();
    setImportOpen(false);
    setImportDraft('');
    Alert.alert('匯入完成', summarizeImport(result));
  };

  const confirmImport = async () => {
    if (importBusy) return;
    setImportBusy(true);
    try {
      await runImportText(importDraft);
    } catch (e) {
      Alert.alert('匯入失敗', e instanceof Error ? e.message : String(e));
    } finally {
      setImportBusy(false);
    }
  };

  const openImport = () => {
    setImportDraft('');
    setImportOpen(true);
  };

  const fillTemplate = () => setImportDraft(templateJson());

  const runSync = async () => {
    if (syncBusy) return;
    setSyncBusy(true);
    const r = await syncNow();
    invalidate();
    setSyncBusy(false);
    Alert.alert('雲端同步', r.message);
  };

  return (
    <DismissKeyboard>
    <ScrollView
      style={styles.root}
      contentContainerStyle={{ paddingBottom: 40 }}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      onScrollBeginDrag={Keyboard.dismiss}>
      <View style={[styles.header, { paddingTop: insets.top + S.sm }]}>
        <Text style={styles.headerTitle}>我</Text>
        <View style={styles.headerActions}>
          <Pressable
            onPress={shareImportTemplate}
            hitSlop={10}
            style={styles.headerIconBtn}
            accessibilityRole="button"
            accessibilityLabel="下載匯入 template">
            <Icon name="download" size={20} color={C.textDim} />
          </Pressable>
          <Pressable
            onPress={openImport}
            disabled={importBusy}
            hitSlop={10}
            style={styles.headerIconBtn}
            accessibilityRole="button"
            accessibilityLabel="匯入資料">
            {importBusy ? (
              <ActivityIndicator size="small" color={C.textDim} />
            ) : (
              <Icon name="upload" size={20} color={C.textDim} />
            )}
          </Pressable>
          <Pressable
            onPress={exportTranscripts}
            hitSlop={10}
            style={styles.headerIconBtn}
            accessibilityRole="button"
            accessibilityLabel="匯出逐字稿">
            <Icon name="share" size={20} color={C.textDim} />
          </Pressable>
          {syncConfigured ? (
            <Pressable
              onPress={runSync}
              disabled={syncBusy}
              hitSlop={10}
              style={styles.headerIconBtn}
              accessibilityRole="button"
              accessibilityLabel="同步到雲端">
              {syncBusy ? (
                <ActivityIndicator size="small" color={C.textDim} />
              ) : (
                <Icon name="cloud" size={20} color={C.textDim} />
              )}
            </Pressable>
          ) : null}
        </View>
      </View>

      <Modal
        visible={importOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setImportOpen(false)}>
        <View style={[styles.importSheet, { paddingTop: insets.top + S.md }]}>
          <View style={styles.importTop}>
            <Text style={styles.importTitle}>匯入資料</Text>
            <Pressable onPress={() => setImportOpen(false)} hitSlop={12}>
              <Icon name="x" size={22} color={C.textDim} />
            </Pressable>
          </View>
          <Text style={styles.importHint}>
            貼上 rwa-import JSON（可先撳 ↓ 分享 template，改完再貼返嚟）。
          </Text>
          <Pressable onPress={fillTemplate} style={styles.importLink}>
            <Text style={styles.importLinkText}>填入空白 template</Text>
          </Pressable>
          <TextInput
            value={importDraft}
            onChangeText={setImportDraft}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={'{\n  "format": "rwa-import",\n  ...\n}'}
            placeholderTextColor={C.textFaint}
            style={styles.importInput}
            textAlignVertical="top"
          />
          <Pressable
            onPress={confirmImport}
            disabled={importBusy || !importDraft.trim()}
            style={[
              styles.importBtn,
              (!importDraft.trim() || importBusy) && styles.importBtnDisabled,
            ]}>
            <Text style={styles.importBtnText}>{importBusy ? '匯入緊…' : '確認匯入'}</Text>
          </Pressable>
        </View>
      </Modal>

      <CalendarNav
        label={monthLabel(anchor)}
        expanded={expanded}
        onPrev={() => shift(-1)}
        onNext={() => shift(1)}
        onLabelPress={() => setExpanded((v) => !v)}
      />

      <View style={styles.weekHead}>
        {WEEKDAY_ZH.map((w) => (
          <Text key={w} style={styles.weekHeadCell}>
            {w}
          </Text>
        ))}
      </View>

      <View style={styles.grid}>
        {days.map((d, i) => {
          if (!d) return <View key={`x${i}`} style={styles.cell} />;
          const active = d === selected;
          return (
            <Pressable key={d} onPress={() => setSelected(d)} style={styles.cell}>
              <View style={[styles.dayNumWrap, active && styles.dayNumActive]}>
                <Text
                  style={[
                    styles.dayNum,
                    active && styles.dayNumTextActive,
                    !active && isToday(d) && styles.dayNumToday,
                  ]}>
                  {dayOfMonth(d)}
                </Text>
              </View>
              <View style={[styles.dot, marked.has(d) ? styles.dotOn : styles.dotOff]} />
            </Pressable>
          );
        })}
      </View>

      <View style={styles.statsRow}>
        <Stat label="紀錄區" value={`${stats.inbox}`} />
        <Stat label="Push 決定" value={`${stats.decisions}`} />
        <Stat
          label="改咗 AI 建議"
          value={stats.overrideRate === null ? '—' : `${stats.overrideRate}%`}
        />
      </View>

      {groups.length === 0 ? (
        <Text style={styles.empty}>呢日冇記錄</Text>
      ) : (
        groups.map((g) => (
          <ThoughtCard
            key={g.idea_id}
            group={g}
            onPressKnowledge={() => router.push(`/idea/${g.idea_id}`)}
          />
        ))
      )}
    </ScrollView>
    </DismissKeyboard>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: S.lg,
    paddingBottom: S.sm,
  },
  headerTitle: { fontSize: 28, fontWeight: '700', color: C.text },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  headerIconBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekHead: { flexDirection: 'row', paddingHorizontal: S.md },
  weekHeadCell: { flex: 1, textAlign: 'center', fontSize: 11, color: C.textFaint },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: S.md, paddingBottom: S.md },
  cell: { width: `${100 / 7}%`, alignItems: 'center', gap: 3, paddingVertical: 5 },
  dayNumWrap: {
    width: 32,
    height: 32,
    borderRadius: R.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNumActive: { backgroundColor: C.ink },
  dayNum: { fontSize: 15, color: C.text },
  dayNumTextActive: { color: '#fff', fontWeight: '600' },
  dayNumToday: { fontWeight: '700' },
  dot: { width: 4, height: 4, borderRadius: 2 },
  dotOn: { backgroundColor: C.purple },
  dotOff: { backgroundColor: 'transparent' },
  statsRow: {
    flexDirection: 'row',
    marginHorizontal: S.lg,
    marginBottom: S.lg,
    backgroundColor: C.card,
    borderRadius: R.card,
    paddingVertical: S.md,
  },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: { fontSize: 20, fontWeight: '700', color: C.text },
  statLabel: { fontSize: 11, color: C.textFaint },
  empty: { textAlign: 'center', color: C.textFaint, marginTop: S.xl, fontSize: 14 },
  importSheet: {
    flex: 1,
    backgroundColor: C.bg,
    paddingHorizontal: S.lg,
    paddingBottom: S.xl,
  },
  importTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: S.sm,
  },
  importTitle: { fontSize: 20, fontWeight: '700', color: C.text },
  importHint: { fontSize: 13, lineHeight: 18, color: C.textDim, marginBottom: S.sm },
  importLink: { alignSelf: 'flex-start', marginBottom: S.sm },
  importLinkText: { fontSize: 13, fontWeight: '600', color: C.purple },
  importInput: {
    flex: 1,
    backgroundColor: C.card,
    borderRadius: R.card,
    padding: S.md,
    fontSize: 13,
    lineHeight: 18,
    color: C.text,
  },
  importBtn: {
    marginTop: S.md,
    backgroundColor: C.ink,
    borderRadius: R.pill,
    paddingVertical: 14,
    alignItems: 'center',
  },
  importBtnDisabled: { opacity: 0.4 },
  importBtnText: { color: '#fff', fontSize: 15, fontWeight: '600' },
});
