import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  Flame,
  TrendingUp,
  ArrowRight,
  Globe,
  Clock,
  Brain,
  ChevronRight,
} from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useStudentData } from '@/lib/useStudentData';
import { useAsyncData } from '@/lib/useAsyncData';
import { ScoreRing, ProgressRing } from '@/components/ScoreRing';
import { Card, SectionHeader, ProgressBar, Badge, ErrorState } from '@/components/ui';
import {
  formatStudyTime,
  localDateKey,
  recencyWeightedMean,
  recommendFocusArea,
  summarizeMastery,
  type MasteryTrend,
} from '@/lib/scoring';

const TREND_SYMBOL: Record<MasteryTrend, string> = { up: '↑', down: '↓', flat: '→', new: '•' };

export default function HomeScreen() {
  const router = useRouter();
  const data = useStudentData();
  const home = useAsyncData(async () => {
    const [profile, masteryEvents, leaderboard, today, overview, opportunities] = await Promise.all([
      data.getProfile(),
      data.getMasteryEvents(),
      data.getLeaderboard('global', 3),
      data.getSessionsOnDate(localDateKey()),
      data.getCompetitionOverview(),
      data.getMyOpportunities(),
    ]);
    return { profile, masteryEvents, leaderboard, today, overview, opportunities };
  });

  const greeting = (() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  })();

  if (home.loading) {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.loadingText}>Loading...</Text>
      </View>
    );
  }

  if (!home.data) {
    return (
      <View style={styles.loadingContainer}>
        <ErrorState message={home.error?.message ?? 'Could not load your data'} onRetry={home.reload} />
      </View>
    );
  }

  const { profile, masteryEvents, leaderboard, today, overview, opportunities } = home.data;
  const { standing, season } = overview;
  // Best next opportunity: eligible first, then may-be-eligible, soonest deadline (server order).
  const nextOpportunity =
    opportunities.find((o) => o.eligibility === 'eligible') ??
    opportunities.find((o) => o.eligibility === 'may_be_eligible') ??
    opportunities[0] ??
    null;
  const subjectMastery = summarizeMastery(masteryEvents);
  const recommendation = recommendFocusArea(subjectMastery);
  const topThree = leaderboard.filter((e) => e.rank <= 3);
  const studiedTodaySec = today.reduce((sum, s) => sum + s.actual_duration_sec, 0);
  const masteryToday =
    today.length > 0
      ? Math.round(recencyWeightedMean(today.map((s) => Number(s.mastery_pct))))
      : null;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={home.refreshing} onRefresh={home.refresh} />}
      showsVerticalScrollIndicator={false}
    >
      {home.error ? <ErrorState compact message={home.error.message} onRetry={home.reload} /> : null}

      <View style={styles.header}>
        <View>
          <Text style={styles.greeting}>{greeting},</Text>
          <Text style={styles.name}>{profile.name}</Text>
        </View>
        <View style={styles.flagContainer}>
          <Text style={styles.flagEmoji}>{countryCodeToEmoji(profile.countryCode)}</Text>
        </View>
      </View>

      <View style={styles.goalBanner}>
        <View style={styles.goalLeft}>
          <Flame size={20} color={Colors.warning[500]} strokeWidth={2} />
          <Text style={styles.goalText}>Reach {profile.nextGoalScore} Scholar Score</Text>
        </View>
        <Text style={styles.goalProgress}>
          {profile.scholarScore.toFixed(1)} → {profile.nextGoalScore}
        </Text>
      </View>

      <Card style={styles.scoreCard} padding={Spacing.lg}>
        <View style={styles.scoreRow}>
          <ScoreRing score={profile.scholarScore} size={110} label="Scholar" color={Colors.primary[500]} />
          <View style={styles.scoreDetails}>
            <View style={styles.scoreStatRow}>
              <TrendingUp size={18} color={Colors.success[500]} strokeWidth={2} />
              <View>
                <Text style={styles.scoreStatValue}>{profile.focusScore.toFixed(1)}/30</Text>
                <Text style={styles.scoreStatLabel}>Focus Score</Text>
              </View>
            </View>
            <View style={styles.scoreStatRow}>
              <Brain size={18} color={Colors.accent[500]} strokeWidth={2} />
              <View>
                <Text style={styles.scoreStatValue}>{profile.masteryScore.toFixed(1)}/70</Text>
                <Text style={styles.scoreStatLabel}>Mastery Score</Text>
              </View>
            </View>
            <View style={styles.scoreStatRow}>
              <Globe size={18} color={Colors.primary[600]} strokeWidth={2} />
              <View>
                <Text style={styles.scoreStatValue} testID="home-global-rank">
                  {standing.global_rank ? `#${standing.global_rank.toLocaleString()}` : '—'}
                </Text>
                <Text style={styles.scoreStatLabel}>
                  {standing.global_rank ? `Global Rank of ${standing.global_field.toLocaleString()}` : 'Not ranked yet'}
                </Text>
              </View>
            </View>
          </View>
        </View>
      </Card>

      <View style={styles.todayRow}>
        <View style={styles.todayStat}>
          <Clock size={16} color={Colors.neutral[500]} strokeWidth={2} />
          <Text style={styles.todayStatValue} testID="home-studied-today">
            {formatStudyTime(studiedTodaySec)}
          </Text>
          <Text style={styles.todayStatLabel}>Studied Today</Text>
        </View>
        <View style={styles.todayStat}>
          <Brain size={16} color={Colors.neutral[500]} strokeWidth={2} />
          <Text style={styles.todayStatValue}>
            {masteryToday === null ? '—' : `${masteryToday}%`}
          </Text>
          <Text style={styles.todayStatLabel}>Mastery Today</Text>
        </View>
        <View style={styles.todayStat}>
          <Flame size={16} color={Colors.warning[500]} strokeWidth={2} />
          <Text style={styles.todayStatValue} testID="home-streak">
            {profile.streak}
          </Text>
          <Text style={styles.todayStatLabel}>Day Streak</Text>
        </View>
      </View>

      <TouchableOpacity
        style={styles.startButton}
        onPress={() => router.push('/study')}
        activeOpacity={0.85}
      >
        <Text style={styles.startButtonText}>START SESSION</Text>
        <ArrowRight size={20} color={Colors.neutral[0]} strokeWidth={2.5} />
      </TouchableOpacity>

      <View style={styles.sectionSpacing}>
        <SectionHeader
          title="Recommended"
          subtitle={
            recommendation
              ? 'Your lowest-mastery area so far'
              : 'Complete a session to get recommendations'
          }
        />
        <Card padding={Spacing.md}>
          <TouchableOpacity
            style={styles.recommendedRow}
            onPress={() => router.push('/study')}
            activeOpacity={0.7}
          >
            <View style={styles.recommendedLeft}>
              <View style={styles.subjectIcon}>
                <Text style={styles.subjectIconText}>
                  {(recommendation?.subjectName ?? 'S').charAt(0)}
                </Text>
              </View>
              <View>
                <Text style={styles.recommendedSubject}>
                  {recommendation?.subjectName ?? 'Start any subject'}
                </Text>
                <Text style={styles.recommendedTopic}>
                  {recommendation
                    ? recommendation.topicName ?? 'General practice'
                    : 'Study, then prove what you learned'}
                </Text>
              </View>
            </View>
            <View style={styles.recommendedRight}>
              {recommendation ? (
                <ProgressRing
                  value={recommendation.masteryPct}
                  max={100}
                  size={56}
                  color={Colors.accent[500]}
                />
              ) : null}
              <ChevronRight size={20} color={Colors.neutral[400]} strokeWidth={2} />
            </View>
          </TouchableOpacity>
        </Card>
      </View>

      <View style={styles.sectionSpacing}>
        <SectionHeader title="Your Progress" subtitle="Subject mastery" />
        <Card padding={Spacing.md}>
          {subjectMastery.length === 0 ? (
            <Text style={styles.emptyText}>
              No assessments yet. Your subject mastery appears after your first session.
            </Text>
          ) : null}
          {subjectMastery.slice(0, 4).map((m) => (
            <View key={m.subjectId} style={styles.masteryRow}>
              <Text style={styles.masterySubject}>{m.subjectName}</Text>
              <View style={styles.masteryRight}>
                <Text style={styles.masteryPct}>{Math.round(m.masteryPct)}%</Text>
                <Text
                  style={[
                    styles.masteryTrend,
                    m.trend === 'up' && styles.trendUp,
                    m.trend === 'down' && styles.trendDown,
                  ]}
                >
                  {TREND_SYMBOL[m.trend]}
                </Text>
              </View>
            </View>
          ))}
        </Card>
      </View>

      <View style={styles.sectionSpacing}>
        <SectionHeader
          title="Next Opportunity"
          action="View All"
          onAction={() => router.push('/opportunities')}
        />
        {nextOpportunity ? (
          <Card padding={Spacing.md} style={styles.opportunityCard}>
            <View style={styles.opportunityHeader}>
              {nextOpportunity.is_demo ? (
                <Badge label="DEMO" backgroundColor={Colors.warning[100]} color={Colors.warning[700]} />
              ) : null}
              <Badge
                label={
                  nextOpportunity.eligibility === 'eligible'
                    ? 'ELIGIBLE'
                    : nextOpportunity.eligibility === 'may_be_eligible'
                    ? 'MAY BE ELIGIBLE'
                    : 'NOT ELIGIBLE YET'
                }
                backgroundColor={nextOpportunity.eligibility === 'eligible' ? Colors.success[100] : Colors.neutral[100]}
                color={nextOpportunity.eligibility === 'eligible' ? Colors.success[700] : Colors.neutral[600]}
              />
              <Text style={styles.opportunityType}>{nextOpportunity.opportunity_type}</Text>
            </View>
            <Text style={styles.opportunityTitle}>{nextOpportunity.title}</Text>
            <Text style={styles.opportunityProvider}>
              {nextOpportunity.provider}
              {nextOpportunity.deadline
                ? ` · Deadline ${new Date(nextOpportunity.deadline).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
                : ''}
            </Text>
            {nextOpportunity.min_scholar_score > 0 ? (
              <View style={styles.opportunityProgress}>
                <ProgressBar
                  value={profile.scholarScore}
                  max={Number(nextOpportunity.min_scholar_score)}
                  color={Colors.primary[500]}
                  height={6}
                  showValue
                  label="Scholar Score toward requirement"
                />
              </View>
            ) : null}
          </Card>
        ) : (
          <Card padding={Spacing.md}>
            <Text style={styles.emptyText}>No open opportunities are listed right now.</Text>
          </Card>
        )}
      </View>

      {season ? (
        <View style={styles.sectionSpacing}>
          <SectionHeader title="Competition" action="Compete" onAction={() => router.push('/compete')} />
          <Card padding={Spacing.md}>
            <Text style={styles.recommendedSubject}>{season.name}</Text>
            <Text style={styles.recommendedTopic} testID="home-season-status">
              {season.my.status.replace(/_/g, ' ').toUpperCase()}
              {season.my.season_rank ? ` · Season rank #${season.my.season_rank} of ${season.my.field_size}` : ''}
            </Text>
          </Card>
        </View>
      ) : null}

      <View style={styles.sectionSpacing}>
        <SectionHeader
          title="Top Scholars"
          subtitle="Real students ranked by Scholar Score"
          action="Leaderboard"
          onAction={() => router.push('/compete')}
        />
        <Card padding={Spacing.sm}>
          {topThree.length === 0 ? (
            <Text style={styles.emptyText}>No students are ranked yet.</Text>
          ) : null}
          {topThree.map((entry) => (
            <View key={`${entry.rank}-${entry.display_name}`} style={styles.leaderboardRow}>
              <View style={styles.rankContainer}>
                <Text style={styles.rankNumber}>{entry.rank}</Text>
              </View>
              <View style={styles.leaderboardInfo}>
                <Text style={styles.leaderboardName}>
                  {entry.display_name}
                  {entry.is_me ? ' (You)' : ''}
                </Text>
                <Text style={styles.leaderboardCountry}>
                  {countryCodeToEmoji(entry.country_code || '')} {entry.country}
                </Text>
              </View>
              <Text style={styles.leaderboardScore}>{Number(entry.scholar_score).toFixed(1)}</Text>
            </View>
          ))}
        </Card>
      </View>

      <View style={styles.bottomSpacer} />
    </ScrollView>
  );
}

function countryCodeToEmoji(code: string): string {
  if (!code || code.length !== 2) return '🌍';
  const codePoints = code
    .toUpperCase()
    .split('')
    .map((char) => 127397 + char.charCodeAt(0));
  return String.fromCodePoint(...codePoints);
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.neutral[50],
  },
  content: {
    paddingHorizontal: Spacing.md,
    paddingTop: Platform.OS === 'web' ? Spacing.lg : Spacing.xl,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.neutral[50],
  },
  loadingText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 16,
    color: Colors.neutral[400],
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  greeting: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 14,
    color: Colors.neutral[500],
  },
  name: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 26,
    color: Colors.neutral[900],
    marginTop: 2,
  },
  flagContainer: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.neutral[100],
    justifyContent: 'center',
    alignItems: 'center',
  },
  flagEmoji: {
    fontSize: 22,
  },
  goalBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Colors.warning[50],
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.warning[200],
  },
  goalLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  goalText: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.warning[800],
  },
  goalProgress: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 13,
    color: Colors.warning[700],
  },
  scoreCard: {
    marginBottom: Spacing.md,
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.lg,
  },
  scoreDetails: {
    flex: 1,
    gap: 14,
  },
  scoreStatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  scoreStatValue: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 18,
    color: Colors.neutral[900],
  },
  scoreStatLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 11,
    color: Colors.neutral[500],
  },
  todayRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: Spacing.md,
    gap: Spacing.sm,
  },
  todayStat: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.md,
    paddingVertical: Spacing.sm + 2,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
  },
  todayStatValue: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 18,
    color: Colors.neutral[900],
    marginTop: 4,
  },
  todayStatLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 10,
    color: Colors.neutral[500],
    marginTop: 2,
    textAlign: 'center',
  },
  startButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md + 2,
    marginBottom: Spacing.lg,
    shadowColor: Colors.primary[600],
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 4,
  },
  startButtonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.neutral[0],
    letterSpacing: 1,
  },
  sectionSpacing: {
    marginBottom: Spacing.lg,
  },
  recommendedRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  recommendedLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  subjectIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: Colors.primary[100],
    justifyContent: 'center',
    alignItems: 'center',
  },
  subjectIconText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 20,
    color: Colors.primary[700],
  },
  recommendedSubject: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 15,
    color: Colors.neutral[900],
  },
  recommendedTopic: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[500],
    marginTop: 2,
  },
  recommendedRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  masteryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.neutral[100],
  },
  masterySubject: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 14,
    color: Colors.neutral[700],
  },
  masteryRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  masteryPct: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.neutral[900],
  },
  masteryTrend: {
    fontSize: 16,
    color: Colors.neutral[400],
  },
  trendUp: {
    color: Colors.success[500],
  },
  trendDown: {
    color: Colors.error[500],
  },
  emptyText: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[500],
    paddingVertical: Spacing.sm,
  },
  opportunityCard: {
    borderWidth: 1,
    borderColor: Colors.primary[200],
  },
  opportunityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  opportunityType: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.neutral[500],
  },
  opportunityTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 17,
    color: Colors.neutral[900],
  },
  opportunityProvider: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[500],
    marginTop: 2,
  },
  opportunityProgress: {
    marginTop: Spacing.md,
    gap: 6,
  },
  opportunityProgressRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  opportunityScoreLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.neutral[500],
  },
  opportunityScoreValue: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 12,
    color: Colors.neutral[700],
  },
  leaderboardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.neutral[100],
    gap: 12,
  },
  rankContainer: {
    width: 28,
    alignItems: 'center',
  },
  rankNumber: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.neutral[700],
  },
  leaderboardInfo: {
    flex: 1,
  },
  leaderboardName: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[900],
  },
  leaderboardCountry: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    marginTop: 1,
  },
  leaderboardScore: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.primary[600],
  },
  bottomSpacer: {
    height: Spacing.xxl,
  },
});
