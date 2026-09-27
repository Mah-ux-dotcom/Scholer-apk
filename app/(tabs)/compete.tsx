import { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Platform,
  RefreshControl,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  Trophy,
  Globe,
  Flag,
  Users,
  Target,
  ArrowRight,
  Flame,
  Brain,
  TrendingUp,
} from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useStudentData } from '@/lib/useStudentData';
import { useAsyncData } from '@/lib/useAsyncData';
import { Card, SectionHeader, Badge, ErrorState } from '@/components/ui';

type Tab = 'global' | 'national' | 'friends';

export default function CompeteScreen() {
  const router = useRouter();
  const data = useStudentData();
  const [activeTab, setActiveTab] = useState<Tab>('global');
  const query = useAsyncData(async () => {
    const [profile, global, national, friends, competitions, compResults] = await Promise.all([
      data.getProfile(),
      data.getLeaderboard('global'),
      data.getLeaderboard('national'),
      data.getFriends(),
      data.getCompetitions(),
      data.getCompetitionResults(),
    ]);
    return { profile, global, national, friends, competitions, compResults };
  });

  if (!query.data) {
    return (
      <View style={[styles.container, styles.centered]}>
        {query.loading ? (
          <Text style={styles.loadingText}>Loading rankings...</Text>
        ) : (
          <ErrorState message={query.error?.message ?? 'Could not load rankings'} onRetry={query.reload} />
        )}
      </View>
    );
  }

  const { profile, friends, competitions, compResults } = query.data;
  // Demo leaderboard only: the seeded "current student" row is excluded so demo
  // data is never presented as the student's real rank (real ranking: Phase 3).
  const entries = (activeTab === 'national' ? query.data.national : query.data.global).filter(
    (e) => !e.is_current_student,
  );
  const topThree = entries.slice(0, 3);
  const restEntries = entries.slice(3);
  const currentComp = competitions[0];
  const currentResult = compResults[0];

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={query.refreshing} onRefresh={query.refresh} />}
    >
      {query.error ? <ErrorState compact message={query.error.message} onRetry={query.reload} /> : null}
      <Text style={styles.pageTitle}>Compete</Text>
      <Text style={styles.pageSubtitle}>
        Your ranking will reflect demonstrated academic performance
      </Text>

      <View style={styles.performanceCard}>
        <View style={styles.performanceHeader}>
          <Text style={styles.performanceTitle}>Your Performance</Text>
          <Badge label="YOUR REAL DATA" backgroundColor={Colors.success[100]} color={Colors.success[700]} />
        </View>
        <View style={styles.performanceRow}>
          <View style={styles.performanceItem}>
            <TrendingUp size={16} color={Colors.primary[500]} strokeWidth={2} />
            <Text style={styles.performanceValue}>{profile.scholarScore.toFixed(1)}</Text>
            <Text style={styles.performanceLabel}>Scholar</Text>
          </View>
          <View style={styles.performanceItem}>
            <Target size={16} color={Colors.success[500]} strokeWidth={2} />
            <Text style={styles.performanceValue}>{profile.focusScore.toFixed(1)}</Text>
            <Text style={styles.performanceLabel}>Focus /30</Text>
          </View>
          <View style={styles.performanceItem}>
            <Brain size={16} color={Colors.accent[500]} strokeWidth={2} />
            <Text style={styles.performanceValue}>{profile.masteryScore.toFixed(1)}</Text>
            <Text style={styles.performanceLabel}>Mastery /70</Text>
          </View>
          <View style={styles.performanceItem}>
            <Flame size={16} color={Colors.warning[500]} strokeWidth={2} />
            <Text style={styles.performanceValue}>{profile.streak}</Text>
            <Text style={styles.performanceLabel}>Streak</Text>
          </View>
        </View>
        <Text style={styles.performanceNote}>
          {profile.totalSessions} completed {profile.totalSessions === 1 ? 'session' : 'sessions'} · Your
          global rank will appear when live rankings launch.
        </Text>
      </View>

      <View style={styles.competitionCard}>
        <View style={styles.competitionHeader}>
          <View style={styles.competitionIcon}>
            <Trophy size={20} color={Colors.warning[500]} strokeWidth={2} />
          </View>
          <View style={styles.competitionInfo}>
            <Text style={styles.competitionName}>{currentComp?.name || 'Global Scholar Competition'}</Text>
            <Text style={styles.competitionSeason}>{currentComp?.season}</Text>
          </View>
          <Badge label="DEMO" backgroundColor={Colors.warning[100]} color={Colors.warning[700]} />
        </View>

        <View style={styles.funnelContainer}>
          <View style={styles.funnelStep}>
            <View style={styles.funnelCircle}>
              <Users size={14} color={Colors.primary[600]} strokeWidth={2} />
            </View>
            <Text style={styles.funnelLabel}>All Students</Text>
            <Text style={styles.funnelValue}>
              {(currentComp?.total_participants || 154200).toLocaleString()}
            </Text>
          </View>
          <View style={styles.funnelConnector} />
          <View style={styles.funnelStep}>
            <View style={[styles.funnelCircle, { backgroundColor: Colors.accent[100] }]}>
              <Target size={14} color={Colors.accent[600]} strokeWidth={2} />
            </View>
            <Text style={styles.funnelLabel}>Top Qualifiers</Text>
            <Text style={styles.funnelValue}>
              {(currentComp?.qualification_pool || 5000).toLocaleString()}
            </Text>
          </View>
          <View style={styles.funnelConnector} />
          <View style={styles.funnelStep}>
            <View style={[styles.funnelCircle, { backgroundColor: Colors.warning[100] }]}>
              <Trophy size={14} color={Colors.warning[600]} strokeWidth={2} />
            </View>
            <Text style={styles.funnelLabel}>Final Candidates</Text>
            <Text style={styles.funnelValue}>Partner Selected</Text>
          </View>
        </View>

        {currentResult ? (
          <View style={styles.yourStatus}>
            <Text style={styles.yourStatusLabel}>Sample position (demo)</Text>
            <Text style={styles.yourStatusRank}>
              #{currentResult.rank.toLocaleString()}
            </Text>
            {currentResult.qualified ? (
              <Badge label="QUALIFIED" backgroundColor={Colors.success[100]} color={Colors.success[700]} />
            ) : (
              <Badge label="NOT QUALIFIED" backgroundColor={Colors.neutral[100]} color={Colors.neutral[500]} />
            )}
          </View>
        ) : null}

        {currentResult && !currentResult.qualified ? (
          <View style={styles.notQualifiedCard}>
            <Text style={styles.notQualifiedTitle}>
              Demo example: a student who doesn't qualify for this season's competition.
            </Text>
            <Text style={styles.notQualifiedSubtitle}>
              Your journey continues.
            </Text>
            <TouchableOpacity
              style={styles.notQualifiedButton}
              onPress={() => router.push('/opportunities')}
              activeOpacity={0.85}
            >
              <Text style={styles.notQualifiedButtonText}>VIEW EXTERNAL OPPORTUNITIES</Text>
              <ArrowRight size={16} color={Colors.primary[600]} strokeWidth={2.5} />
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      <SectionHeader title="Demo Leaderboard" subtitle="Sample data — not live rankings" />

      <View style={styles.tabContainer}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'global' && styles.tabActive]}
          onPress={() => setActiveTab('global')}
        >
          <Globe size={16} color={activeTab === 'global' ? Colors.primary[600] : Colors.neutral[400]} strokeWidth={2} />
          <Text style={[styles.tabText, activeTab === 'global' && styles.tabTextActive]}>Global</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'national' && styles.tabActive]}
          onPress={() => setActiveTab('national')}
        >
          <Flag size={16} color={activeTab === 'national' ? Colors.primary[600] : Colors.neutral[400]} strokeWidth={2} />
          <Text style={[styles.tabText, activeTab === 'national' && styles.tabTextActive]}>National</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'friends' && styles.tabActive]}
          onPress={() => setActiveTab('friends')}
        >
          <Users size={16} color={activeTab === 'friends' ? Colors.primary[600] : Colors.neutral[400]} strokeWidth={2} />
          <Text style={[styles.tabText, activeTab === 'friends' && styles.tabTextActive]}>Friends</Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'friends' ? (
        <View style={styles.friendsList}>
          {friends.length === 0 ? (
            <Text style={styles.loadingText}>No friends yet.</Text>
          ) : null}
          {friends.map((friend, i) => (
            <View key={friend.id} style={styles.leaderboardRow}>
              <View style={styles.rankContainer}>
                <Text style={styles.rankNumber}>{i + 1}</Text>
              </View>
              <View style={styles.leaderboardInfo}>
                <Text style={styles.leaderboardName}>{friend.name}</Text>
                <Text style={styles.leaderboardCountry}>
                  {countryCodeToEmoji(friend.country_code || '')} {friend.country} · {friend.streak} day streak
                </Text>
              </View>
              <View style={styles.leaderboardRight}>
                <Text style={styles.leaderboardScore}>
                  {Number(friend.scholar_score).toFixed(1)}
                </Text>
                {friend.status === 'pending' ? (
                  <Badge label="PENDING" size="sm" backgroundColor={Colors.warning[100]} color={Colors.warning[700]} />
                ) : null}
              </View>
            </View>
          ))}
        </View>
      ) : (
        <>
          {topThree.length > 0 ? (
            <View style={styles.podiumContainer}>
              {topThree.map((entry, i) => (
                <View
                  key={entry.id}
                  style={[
                    styles.podiumBlock,
                    i === 0 && styles.podiumFirst,
                    i === 1 && styles.podiumSecond,
                    i === 2 && styles.podiumThird,
                  ]}
                >
                  <Text style={styles.podiumEmoji}>
                    {i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉'}
                  </Text>
                  <Text style={styles.podiumName} numberOfLines={1}>
                    {entry.student_name}
                  </Text>
                  <Text style={styles.podiumScore}>
                    {Number(entry.scholar_score).toFixed(1)}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          <Card padding={Spacing.sm} style={styles.leaderboardCard}>
            {restEntries.map((entry, i) => {
              const rank = i + 4;
              return (
                <View key={entry.id} style={styles.leaderboardRow}>
                  <View style={styles.rankContainer}>
                    <Text style={styles.rankNumber}>{rank}</Text>
                  </View>
                  <View style={styles.leaderboardInfo}>
                    <Text style={styles.leaderboardName}>{entry.student_name}</Text>
                    <Text style={styles.leaderboardCountry}>
                      {countryCodeToEmoji(entry.country_code || '')} {entry.country}
                    </Text>
                  </View>
                  <Text style={styles.leaderboardScore}>{Number(entry.scholar_score).toFixed(1)}</Text>
                </View>
              );
            })}
          </Card>
        </>
      )}

      <View style={styles.trustNote}>
        <Text style={styles.trustNoteText}>
          Leaderboard entries above are demo data. Rankings will be evidence-based — purchasing
          cannot buy rank or points.
        </Text>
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
  centered: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  performanceCard: {
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.success[200],
    marginBottom: Spacing.lg,
  },
  performanceHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  performanceTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.neutral[900],
  },
  performanceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  performanceItem: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  performanceValue: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 18,
    color: Colors.neutral[900],
  },
  performanceLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 11,
    color: Colors.neutral[500],
  },
  performanceNote: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    marginTop: Spacing.md,
    textAlign: 'center',
  },
  container: {
    flex: 1,
    backgroundColor: Colors.neutral[50],
  },
  content: {
    padding: Spacing.md,
    paddingTop: Platform.OS === 'web' ? Spacing.lg : Spacing.xl,
  },
  pageTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 26,
    color: Colors.neutral[900],
  },
  pageSubtitle: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[500],
    marginTop: 2,
    marginBottom: Spacing.lg,
  },
  competitionCard: {
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    marginBottom: Spacing.lg,
  },
  competitionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: Spacing.md,
  },
  competitionIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.warning[50],
    justifyContent: 'center',
    alignItems: 'center',
  },
  competitionInfo: {
    flex: 1,
  },
  competitionName: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 15,
    color: Colors.neutral[900],
  },
  competitionSeason: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    marginTop: 1,
  },
  funnelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.sm,
    marginBottom: Spacing.md,
  },
  funnelStep: {
    alignItems: 'center',
    flex: 1,
  },
  funnelCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.primary[50],
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  funnelLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 9,
    color: Colors.neutral[500],
    textAlign: 'center',
  },
  funnelValue: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 11,
    color: Colors.neutral[700],
    textAlign: 'center',
    marginTop: 2,
  },
  funnelConnector: {
    width: 24,
    height: 2,
    backgroundColor: Colors.neutral[200],
    marginBottom: 20,
  },
  yourStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.neutral[50],
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  yourStatusLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.neutral[500],
  },
  yourStatusRank: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 20,
    color: Colors.neutral[900],
  },
  notQualifiedCard: {
    marginTop: Spacing.md,
    backgroundColor: Colors.primary[50],
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.primary[200],
  },
  notQualifiedTitle: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[700],
    lineHeight: 20,
  },
  notQualifiedSubtitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 15,
    color: Colors.primary[700],
    marginTop: 4,
  },
  notQualifiedButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: Spacing.md,
    alignSelf: 'flex-start',
  },
  notQualifiedButtonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 13,
    color: Colors.primary[600],
    letterSpacing: 0.5,
  },
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: Colors.neutral[200],
    borderRadius: Radius.lg,
    padding: 4,
    marginBottom: Spacing.md,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: Radius.md,
  },
  tabActive: {
    backgroundColor: Colors.neutral[0],
    shadowColor: Colors.neutral[900],
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  tabText: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.neutral[500],
  },
  tabTextActive: {
    color: Colors.primary[600],
  },
  loadingText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 14,
    color: Colors.neutral[400],
    textAlign: 'center',
    paddingVertical: Spacing.xl,
  },
  podiumContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  podiumBlock: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
  },
  podiumFirst: {
    borderColor: Colors.warning[300],
    backgroundColor: Colors.warning[50],
  },
  podiumSecond: {
    borderColor: Colors.neutral[300],
  },
  podiumThird: {
    borderColor: Colors.neutral[300],
  },
  podiumEmoji: {
    fontSize: 28,
    marginBottom: 4,
  },
  podiumName: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 12,
    color: Colors.neutral[700],
    textAlign: 'center',
  },
  podiumScore: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.neutral[900],
    marginTop: 2,
  },
  leaderboardCard: {
    marginBottom: Spacing.md,
  },
  leaderboardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.neutral[100],
    gap: 12,
  },
  leaderboardRowMe: {
    backgroundColor: Colors.primary[50],
    marginHorizontal: -Spacing.sm,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.sm,
    borderBottomColor: Colors.primary[100],
  },
  rankContainer: {
    width: 32,
    alignItems: 'center',
  },
  rankNumber: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 14,
    color: Colors.neutral[600],
  },
  rankNumberMe: {
    color: Colors.primary[600],
  },
  leaderboardInfo: {
    flex: 1,
  },
  leaderboardName: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[900],
  },
  leaderboardNameMe: {
    color: Colors.primary[700],
  },
  leaderboardCountry: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 11,
    color: Colors.neutral[500],
    marginTop: 1,
  },
  leaderboardRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  leaderboardScore: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 15,
    color: Colors.primary[600],
  },
  leaderboardScoreMe: {
    color: Colors.primary[700],
  },
  friendsList: {
    gap: Spacing.sm,
  },
  myPositionCard: {
    backgroundColor: Colors.primary[50],
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.primary[200],
    marginBottom: Spacing.md,
  },
  myPositionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  myPositionRank: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.primary[700],
  },
  myPositionName: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.primary[700],
  },
  myPositionScore: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.primary[700],
  },
  trustNote: {
    backgroundColor: Colors.neutral[100],
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginTop: Spacing.sm,
  },
  trustNoteText: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    textAlign: 'center',
    lineHeight: 18,
  },
  bottomSpacer: {
    height: Spacing.xxl,
  },
});
