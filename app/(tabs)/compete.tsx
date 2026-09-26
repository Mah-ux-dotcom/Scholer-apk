import { useEffect, useState, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Platform,
  RefreshControl,
  SectionList,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  Trophy,
  Globe,
  Flag,
  Users,
  ChevronRight,
  TrendingDown,
  Target,
  ArrowRight,
  Briefcase,
} from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useStudentData } from '@/lib/useStudentData';
import { Card, SectionHeader, Badge, EmptyState } from '@/components/ui';
import type { LeaderboardEntry, Competition, CompetitionResult, Friend } from '@/lib/types';

type Tab = 'global' | 'national' | 'friends';

export default function CompeteScreen() {
  const router = useRouter();
  const data = useStudentData();
  const [activeTab, setActiveTab] = useState<Tab>('global');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [competitions, setCompetitions] = useState<Competition[]>([]);
  const [compResults, setCompResults] = useState<CompetitionResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    const [global, national, fr, comps, results] = await Promise.all([
      data.getLeaderboard('global'),
      data.getLeaderboard('national'),
      data.getFriends(),
      data.getCompetitions(),
      data.getCompetitionResults(),
    ]);
    setEntries(activeTab === 'global' ? global : national);
    setFriends(fr);
    setCompetitions(comps);
    setCompResults(results);
    setLoading(false);
  }, [data, activeTab]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  }, [loadData]);

  const switchTab = async (tab: Tab) => {
    setActiveTab(tab);
    setLoading(true);
    if (tab === 'global') {
      const g = await data.getLeaderboard('global');
      setEntries(g);
    } else if (tab === 'national') {
      const n = await data.getLeaderboard('national');
      setEntries(n);
    }
    setLoading(false);
  };

  const myEntry = entries.find((e) => e.is_current_student);
  const myRank = myEntry ? entries.findIndex((e) => e.is_current_student) + 1 : 0;
  const topThree = entries.slice(0, 3);
  const restEntries = entries.slice(3);
  const currentComp = competitions[0];
  const currentResult = compResults[0];

  const sections = [
    {
      title: 'Top 3',
      data: topThree,
      type: 'top' as const,
    },
    {
      title: 'All Rankings',
      data: restEntries,
      type: 'rest' as const,
    },
  ];

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <Text style={styles.pageTitle}>Compete</Text>
      <Text style={styles.pageSubtitle}>
        Your ranking reflects demonstrated academic performance
      </Text>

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

        {currentResult && (
          <View style={styles.yourStatus}>
            <Text style={styles.yourStatusLabel}>Your Position</Text>
            <Text style={styles.yourStatusRank}>
              #{currentResult.rank.toLocaleString()}
            </Text>
            {currentResult.qualified ? (
              <Badge label="QUALIFIED" backgroundColor={Colors.success[100]} color={Colors.success[700]} />
            ) : (
              <Badge label="NOT QUALIFIED" backgroundColor={Colors.neutral[100]} color={Colors.neutral[500]} />
            )}
          </View>
        )}

        {!currentResult?.qualified && currentResult && (
          <View style={styles.notQualifiedCard}>
            <Text style={styles.notQualifiedTitle}>
              You didn't qualify for this season's Global Opportunity Competition.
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
        )}
      </View>

      <View style={styles.tabContainer}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'global' && styles.tabActive]}
          onPress={() => switchTab('global')}
        >
          <Globe size={16} color={activeTab === 'global' ? Colors.primary[600] : Colors.neutral[400]} strokeWidth={2} />
          <Text style={[styles.tabText, activeTab === 'global' && styles.tabTextActive]}>Global</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'national' && styles.tabActive]}
          onPress={() => switchTab('national')}
        >
          <Flag size={16} color={activeTab === 'national' ? Colors.primary[600] : Colors.neutral[400]} strokeWidth={2} />
          <Text style={[styles.tabText, activeTab === 'national' && styles.tabTextActive]}>National</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'friends' && styles.tabActive]}
          onPress={() => switchTab('friends')}
        >
          <Users size={16} color={activeTab === 'friends' ? Colors.primary[600] : Colors.neutral[400]} strokeWidth={2} />
          <Text style={[styles.tabText, activeTab === 'friends' && styles.tabTextActive]}>Friends</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <Text style={styles.loadingText}>Loading rankings...</Text>
      ) : activeTab === 'friends' ? (
        <View style={styles.friendsList}>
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
                  {friend.scholar_score.toFixed(1)}
                </Text>
                {friend.status === 'pending' && (
                  <Badge label="PENDING" size="sm" backgroundColor={Colors.warning[100]} color={Colors.warning[700]} />
                )}
              </View>
            </View>
          ))}
        </View>
      ) : (
        <>
          {topThree.length > 0 && (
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
                    {entry.scholar_score.toFixed(1)}
                  </Text>
                </View>
              ))}
            </View>
          )}

          <Card padding={Spacing.sm} style={styles.leaderboardCard}>
            {restEntries.map((entry, i) => {
              const rank = i + 4;
              const isMe = entry.is_current_student;
              return (
                <View
                  key={entry.id}
                  style={[
                    styles.leaderboardRow,
                    isMe && styles.leaderboardRowMe,
                  ]}
                >
                  <View style={styles.rankContainer}>
                    <Text style={[styles.rankNumber, isMe && styles.rankNumberMe]}>
                      {rank}
                    </Text>
                  </View>
                  <View style={styles.leaderboardInfo}>
                    <Text style={[styles.leaderboardName, isMe && styles.leaderboardNameMe]}>
                      {entry.student_name}
                      {isMe && ' (You)'}
                    </Text>
                    <Text style={styles.leaderboardCountry}>
                      {countryCodeToEmoji(entry.country_code || '')} {entry.country}
                    </Text>
                  </View>
                  <Text style={[styles.leaderboardScore, isMe && styles.leaderboardScoreMe]}>
                    {entry.scholar_score.toFixed(1)}
                  </Text>
                </View>
              );
            })}
          </Card>

          {myEntry && myRank > 20 && (
            <View style={styles.myPositionCard}>
              <View style={styles.myPositionRow}>
                <View style={styles.rankContainer}>
                  <Text style={styles.myPositionRank}>#{myRank}</Text>
                </View>
                <View style={styles.leaderboardInfo}>
                  <Text style={styles.myPositionName}>{myEntry.student_name} (You)</Text>
                  <Text style={styles.leaderboardCountry}>
                    {countryCodeToEmoji(myEntry.country_code || '')} {myEntry.country}
                  </Text>
                </View>
                <Text style={styles.myPositionScore}>
                  {myEntry.scholar_score.toFixed(1)}
                </Text>
              </View>
            </View>
          )}
        </>
      )}

      <View style={styles.trustNote}>
        <Text style={styles.trustNoteText}>
          Rankings are evidence-based. Purchasing cannot buy rank or points.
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
