import { useCallback } from 'react';
import { StyleSheet, View, Text, ScrollView, TouchableOpacity, Platform, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronLeft, Lock, Crown } from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useStudentData } from '@/lib/useStudentData';
import { useAsyncData } from '@/lib/useAsyncData';
import { useSubscription } from '@/lib/subscription/SubscriptionProvider';
import { unavailableMessage } from '@/lib/subscription/model';
import { computeStudyInsights, type DayPart, type StudyInsights } from '@/lib/insights';
import { Card, SectionHeader, ProgressBar, ErrorState } from '@/components/ui';

const DAY_PART_LABEL: Record<DayPart, string> = {
  morning: 'Morning (5–12)',
  afternoon: 'Afternoon (12–17)',
  evening: 'Evening (17–22)',
  night: 'Night (22–5)',
};

/**
 * SCHOLAR Pro: Study Insights. Read-only analytics over the student's own
 * sessions and mastery records. Nothing here affects scores or rankings.
 */
export default function InsightsScreen() {
  const router = useRouter();
  const sub = useSubscription();

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()} accessibilityLabel="Back">
          <ChevronLeft size={22} color={Colors.neutral[700]} strokeWidth={2} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Study Insights</Text>
        <View style={styles.backButton} />
      </View>
      {sub.state.kind === 'loading' || sub.state.kind === 'signed_out' ? (
        <View style={styles.centered}>
          <ActivityIndicator color={Colors.primary[500]} />
          <Text style={styles.muted}>Checking your SCHOLAR Pro status…</Text>
        </View>
      ) : sub.isPro ? (
        <ProInsights />
      ) : (
        <View style={styles.centered} testID="insights-locked">
          <View style={styles.lockCircle}>
            <Lock size={26} color={Colors.warning[600]} strokeWidth={2} />
          </View>
          <Text style={styles.lockTitle}>Study Insights is part of SCHOLAR Pro</Text>
          <Text style={styles.lockText}>
            See your weekly study time, focus habits, best time of day, subject trends and a weak-topic study plan.
          </Text>
          {sub.state.kind === 'unavailable' ? (
            <Text style={styles.lockNote}>{unavailableMessage(sub.state.reason)}</Text>
          ) : sub.state.kind === 'error' ? (
            <Text style={styles.lockNote}>{sub.state.message}</Text>
          ) : null}
          <TouchableOpacity style={styles.proButton} onPress={() => router.push('/pro')} accessibilityLabel="See SCHOLAR Pro">
            <Crown size={18} color={Colors.neutral[0]} strokeWidth={2} />
            <Text style={styles.proButtonText}>SEE SCHOLAR PRO</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

function ProInsights() {
  const data = useStudentData();
  const load = useCallback(async (): Promise<StudyInsights> => {
    const [sessions, mastery] = await Promise.all([data.getSessionHistory(200), data.getMasteryEvents(300)]);
    return computeStudyInsights(sessions, mastery);
  }, [data]);
  const query = useAsyncData(load);

  if (query.loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={Colors.primary[500]} />
      </View>
    );
  }
  if (!query.data) {
    return (
      <View style={styles.centered}>
        <ErrorState message={query.error?.message ?? 'Could not load your insights'} onRetry={query.reload} />
      </View>
    );
  }
  const ins = query.data;
  const maxMinutes = Math.max(1, ...ins.weekly.map((w) => w.minutes));

  return (
    <ScrollView contentContainerStyle={styles.content} testID="insights-pro">
      <Text style={styles.note}>
        Computed from your own study records. Insights never change your Scholar Score, rank or competition results.
      </Text>

      <SectionHeader title="Weekly Study Time" subtitle="Last 8 weeks (recorded time)" />
      <Card padding={Spacing.md}>
        {ins.weekly.map((w) => (
          <View key={w.weekStart} style={styles.barRow}>
            <Text style={styles.barLabel}>{w.weekStart.slice(5)}</Text>
            <View style={styles.barTrack}>
              <ProgressBar value={w.minutes} max={maxMinutes} color={Colors.primary[500]} height={8} />
            </View>
            <Text style={styles.barValue}>{w.minutes} min</Text>
          </View>
        ))}
      </Card>

      <SectionHeader title="Focus Habits" subtitle="Averages over completed sessions" />
      <Card padding={Spacing.md}>
        {ins.focus ? (
          <>
            <Row label="Completed sessions" value={String(ins.focus.sessions)} />
            <Row label="Planned time completed" value={`${ins.focus.avgCompletionPct}%`} />
            <Row label="Paused per session" value={`${ins.focus.avgPauseMin} min`} />
            <Row label="Exit attempts per session" value={String(ins.focus.avgExitAttempts)} />
            <Row label="Focus component" value={`${ins.focus.avgFocusComponent} / 30`} />
            <Row label="Mastery component" value={`${ins.focus.avgMasteryComponent} / 70`} />
          </>
        ) : (
          <Text style={styles.muted}>Complete a study session to see your focus habits.</Text>
        )}
      </Card>

      <SectionHeader title="Best Time to Study" subtitle="Average session score by time of day" />
      <Card padding={Spacing.md}>
        {ins.dayParts.map((p) => (
          <Row
            key={p.part}
            label={`${DAY_PART_LABEL[p.part]}${ins.bestDayPart === p.part ? ' ★' : ''}`}
            value={p.sessions ? `${p.avgSessionScore} · ${p.sessions} ${p.sessions === 1 ? 'session' : 'sessions'}` : '—'}
          />
        ))}
        {!ins.bestDayPart ? <Text style={styles.muted}>Needs at least 2 sessions in a time slot.</Text> : null}
      </Card>

      <SectionHeader title="Subject Trends" subtitle="Earlier vs recent mastery" />
      <Card padding={Spacing.md}>
        {ins.subjects.length === 0 ? <Text style={styles.muted}>No completed sessions yet.</Text> : null}
        {ins.subjects.map((s) => (
          <Row
            key={s.subjectId}
            label={`${s.subjectName} (${s.sessions})`}
            value={
              s.change === null
                ? `${s.recentAvgMastery}%`
                : `${s.earlierAvgMastery}% → ${s.recentAvgMastery}% (${s.change >= 0 ? '+' : ''}${s.change})`
            }
          />
        ))}
      </Card>

      <SectionHeader title="Weak-Topic Study Plan" subtitle="Rule-based, from your Prove It results" />
      <Card padding={Spacing.md}>
        {ins.plan.length === 0 ? <Text style={styles.muted}>Take Prove It assessments to build your plan.</Text> : null}
        {ins.plan.map((p, i) => (
          <View key={`${p.subjectName}-${p.topicName}`} style={styles.planItem}>
            <Text style={styles.planTitle}>
              {i + 1}. {p.topicName} · {p.subjectName} — {Math.round(p.masteryPct)}%
            </Text>
            <Text style={styles.planAction}>{p.action}</Text>
          </View>
        ))}
      </Card>
    </ScrollView>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.neutral[50] },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingTop: Platform.OS === 'web' ? Spacing.lg : Spacing.xl,
    paddingBottom: Spacing.md,
  },
  backButton: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontFamily: Typography.fontFamilyBold, fontSize: 18, color: Colors.neutral[900] },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: Spacing.lg, gap: Spacing.sm },
  content: { padding: Spacing.md, paddingBottom: Spacing.xxl, width: '100%', maxWidth: 560, alignSelf: 'center', gap: Spacing.sm },
  muted: { fontFamily: Typography.fontFamilyRegular, fontSize: 13, color: Colors.neutral[500] },
  note: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[500], lineHeight: 17 },
  lockCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.warning[50],
    justifyContent: 'center',
    alignItems: 'center',
  },
  lockTitle: { fontFamily: Typography.fontFamilyBold, fontSize: 17, color: Colors.neutral[900], textAlign: 'center' },
  lockText: { fontFamily: Typography.fontFamilyRegular, fontSize: 14, color: Colors.neutral[600], textAlign: 'center', lineHeight: 20, maxWidth: 420 },
  lockNote: { fontFamily: Typography.fontFamilyMedium, fontSize: 12, color: Colors.neutral[500], textAlign: 'center', maxWidth: 420 },
  proButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.lg,
    paddingVertical: 12,
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.sm,
  },
  proButtonText: { fontFamily: Typography.fontFamilyBold, fontSize: 14, color: Colors.neutral[0], letterSpacing: 0.5 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  barLabel: { width: 44, fontFamily: Typography.fontFamilyMedium, fontSize: 12, color: Colors.neutral[600] },
  barTrack: { flex: 1 },
  barValue: { width: 60, textAlign: 'right', fontFamily: Typography.fontFamilySemiBold, fontSize: 12, color: Colors.neutral[800] },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, gap: 8 },
  rowLabel: { flex: 1, fontFamily: Typography.fontFamilyRegular, fontSize: 13, color: Colors.neutral[600] },
  rowValue: { fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.neutral[900] },
  planItem: { paddingVertical: 6 },
  planTitle: { fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.neutral[900] },
  planAction: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[600], marginTop: 2 },
});
