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
  Flame,
  TrendingUp,
  Brain,
  Globe,
  Clock,
  Award,
  BookOpen,
  Crown,
  Star,
  Trophy,
  Footprints,
  Moon,
  Sunrise,
  Medal,
  Shield,
  FileText,
  ChevronRight,
  Users,
  Sparkles,
} from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useStudentData } from '@/lib/useStudentData';
import { useAuth } from '@/lib/auth';
import { useAsyncData } from '@/lib/useAsyncData';
import { ScoreRing } from '@/components/ScoreRing';
import { Card, SectionHeader, Badge, ProgressBar, ErrorState } from '@/components/ui';
import { SessionHistoryRow } from '@/components/SessionHistoryRow';
import { SocialPanel } from '@/components/SocialPanel';
import { getStageLabel, formatHours, formatStudyTime, summarizeMastery } from '@/lib/scoring';

const ACHIEVEMENT_ICONS: Record<string, React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>> = {
  footprints: Footprints,
  'book-marked': BookOpen,
  medal: Medal,
  flame: Flame,
  'graduation-cap': Award,
  crown: Crown,
  star: Star,
  trophy: Trophy,
  moon: Moon,
  sunrise: Sunrise,
  award: Award,
};

const TIER_COLORS: Record<string, { bg: string; color: string }> = {
  bronze: { bg: '#fef3c7', color: '#92400e' },
  silver: { bg: '#f1f5f9', color: '#475569' },
  gold: { bg: '#fef3c7', color: '#b45309' },
  platinum: { bg: '#ecfeff', color: '#155e75' },
};

type ProfileTab = 'overview' | 'transcript' | 'achievements' | 'friends';

export default function ProfileScreen() {
  const router = useRouter();
  const data = useStudentData();
  const { user, signOut } = useAuth();
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ProfileTab>('overview');
  const query = useAsyncData(async () => {
    const [profile, masteryEvents, sessions, achievements, friends, challenges, history, progression] =
      await Promise.all([
        data.getProfile(),
        data.getMasteryEvents(),
        data.getSessionHistory(20),
        data.getAchievements(),
        data.getFriends(),
        data.getChallenges(),
        data.getCompetitionHistory(),
        data.getScholarProgression(12),
      ]);
    return { profile, masteryEvents, sessions, achievements, friends, challenges, history, progression };
  });

  if (query.loading) {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.loadingText}>Loading profile...</Text>
      </View>
    );
  }

  if (!query.data) {
    return (
      <View style={styles.loadingContainer}>
        <ErrorState message={query.error?.message ?? 'Could not load your profile'} onRetry={query.reload} />
      </View>
    );
  }

  const { profile, masteryEvents, sessions, achievements, friends, challenges, history, progression } = query.data;
  const mastery = summarizeMastery(masteryEvents);

  const earnedAchievements = achievements.all.filter((a) => achievements.earned.includes(a.id));
  const lockedAchievements = achievements.all.filter((a) => !achievements.earned.includes(a.id));

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={query.refreshing} onRefresh={query.refresh} />}
    >
      {query.error ? <ErrorState compact message={query.error.message} onRetry={query.reload} /> : null}
      <View style={styles.profileHeader}>
        <View style={styles.avatarContainer}>
          <Text style={styles.avatarText}>
            {profile.name?.charAt(0).toUpperCase() || 'S'}
          </Text>
        </View>
        <View style={styles.profileInfo}>
          <Text style={styles.profileName}>{profile.name}</Text>
          <Text style={styles.profileCountry}>
            {countryCodeToEmoji(profile.countryCode || '')} {profile.country}
          </Text>
          <View style={styles.stageRow}>
            <Badge label={getStageLabel(profile.educationalStage || '')} size="md" backgroundColor={Colors.primary[50]} color={Colors.primary[700]} />
          </View>
        </View>
        <TouchableOpacity style={styles.editButton} onPress={() => router.push('/edit-profile')} accessibilityLabel="Edit profile">
          <Text style={styles.editButtonText}>EDIT</Text>
        </TouchableOpacity>
      </View>

      {!profile.isPro && (
        <TouchableOpacity
          style={styles.proBanner}
          onPress={() => router.push('/pro')}
          activeOpacity={0.85}
        >
          <View style={styles.proBannerLeft}>
            <Crown size={20} color={Colors.warning[600]} strokeWidth={2} />
            <View>
              <Text style={styles.proBannerTitle}>Upgrade to SCHOLAR PRO</Text>
              <Text style={styles.proBannerSubtitle}>Advanced analytics, AI study plans, and more</Text>
            </View>
          </View>
          <ChevronRight size={20} color={Colors.warning[600]} strokeWidth={2} />
        </TouchableOpacity>
      )}

      <View style={styles.tabContainer}>
        {([
          { id: 'overview', label: 'Overview' },
          { id: 'transcript', label: 'Transcript' },
          { id: 'achievements', label: 'Awards' },
          { id: 'friends', label: 'Friends' },
        ] as { id: ProfileTab; label: string }[]).map((tab) => (
          <TouchableOpacity
            key={tab.id}
            style={[styles.tab, activeTab === tab.id && styles.tabActive]}
            onPress={() => setActiveTab(tab.id)}
          >
            <Text style={[styles.tabText, activeTab === tab.id && styles.tabTextActive]}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {activeTab === 'overview' && (
        <>
          <Card padding={Spacing.lg} style={styles.scoreCard}>
            <View style={styles.scoreRow}>
              <ScoreRing
                score={profile.scholarScore || 0}
                size={110}
                label="Scholar"
                color={Colors.primary[500]}
              />
              <View style={styles.scoreDetails}>
                <View style={styles.scoreStatRow}>
                  <TrendingUp size={16} color={Colors.success[500]} strokeWidth={2} />
                  <Text style={styles.scoreStatValue}>{profile.focusScore.toFixed(1)}/30</Text>
                  <Text style={styles.scoreStatLabel}>Focus</Text>
                </View>
                <View style={styles.scoreStatRow}>
                  <Brain size={16} color={Colors.accent[500]} strokeWidth={2} />
                  <Text style={styles.scoreStatValue}>{profile.masteryScore.toFixed(1)}/70</Text>
                  <Text style={styles.scoreStatLabel}>Mastery</Text>
                </View>
                <View style={styles.scoreStatRow}>
                  <Globe size={16} color={Colors.primary[600]} strokeWidth={2} />
                  <Text style={styles.scoreStatValue}>{profile.evidenceSessions}/5</Text>
                  <Text style={styles.scoreStatLabel}>Evidence</Text>
                </View>
              </View>
            </View>
          </Card>

          <View style={styles.statsGrid}>
            <View style={styles.statBox}>
              <Flame size={18} color={Colors.warning[500]} strokeWidth={2} />
              <Text style={styles.statBoxValue}>{profile.streak}</Text>
              <Text style={styles.statBoxLabel}>Day Streak</Text>
            </View>
            <View style={styles.statBox}>
              <BookOpen size={18} color={Colors.primary[500]} strokeWidth={2} />
              <Text style={styles.statBoxValue}>{profile.totalSessions}</Text>
              <Text style={styles.statBoxLabel}>Sessions</Text>
            </View>
            <View style={styles.statBox}>
              <Clock size={18} color={Colors.neutral[500]} strokeWidth={2} />
              <Text style={styles.statBoxValue}>{formatStudyTime(profile.totalStudySeconds)}</Text>
              <Text style={styles.statBoxLabel}>Study Time</Text>
            </View>
            <View style={styles.statBox}>
              <Brain size={18} color={Colors.accent[500]} strokeWidth={2} />
              <Text style={styles.statBoxValue}>{Math.round(profile.avgMastery)}%</Text>
              <Text style={styles.statBoxLabel}>Avg Mastery</Text>
            </View>
          </View>

          <View style={styles.sectionSpacing}>
            <SectionHeader title="Subject Mastery" />
            <Card padding={Spacing.md}>
              {mastery.length === 0 ? (
                <Text style={styles.emptyText}>Complete a session to start building subject mastery.</Text>
              ) : null}
              {mastery.map((m) => (
                <View key={m.subjectId}>
                  <View style={styles.masteryRow}>
                    <Text style={styles.masterySubject}>{m.subjectName}</Text>
                    <View style={styles.masteryBarContainer}>
                      <ProgressBar
                        value={m.masteryPct}
                        max={100}
                        color={getMasteryColor(m.masteryPct)}
                        height={6}
                      />
                    </View>
                    <Text style={styles.masteryPct}>{Math.round(m.masteryPct)}%</Text>
                  </View>
                  {m.topics.map((t) => (
                    <Text key={t.topicName} style={styles.topicMasteryText}>
                      {t.topicName}: {Math.round(t.masteryPct)}% · {t.assessments}{' '}
                      {t.assessments === 1 ? 'assessment' : 'assessments'}
                    </Text>
                  ))}
                </View>
              ))}
            </Card>
          </View>

          <View style={styles.sectionSpacing}>
            <SectionHeader title="Recent Sessions" />
            <Card padding={Spacing.sm}>
              {sessions.length === 0 ? (
                <Text style={styles.emptyText}>No study sessions recorded yet.</Text>
              ) : null}
              {sessions.slice(0, 5).map((s) => (
                <SessionHistoryRow key={s.id} session={s} />
              ))}
            </Card>
          </View>
        </>
      )}

      {activeTab === 'transcript' && (
        <>
          <View style={styles.transcriptHeader}>
            <View style={styles.transcriptSeal}>
              <Shield size={20} color={Colors.primary[600]} strokeWidth={2} />
            </View>
            <Text style={styles.transcriptTitle}>SCHOLAR-Generated Academic Record</Text>
            <Text style={styles.transcriptSubtitle}>Not an official school transcript · not verified by any school</Text>
          </View>

          <View style={styles.transcriptNote}>
            <FileText size={14} color={Colors.neutral[500]} strokeWidth={2} />
            <Text style={styles.transcriptNoteText}>
              This record is generated by SCHOLAR from your study sessions, assessments and competition
              results. It is not an official school transcript and has not been verified by any school or
              university. You may use it to support applications.
            </Text>
          </View>

          <Card padding={Spacing.lg} style={styles.transcriptCard}>
            <View style={styles.transcriptStudentInfo}>
              <Text style={styles.transcriptStudentName}>{profile.name}</Text>
              <Text style={styles.transcriptStudentCountry}>
                {countryCodeToEmoji(profile.countryCode || '')} {profile.country}
              </Text>
              <Text style={styles.transcriptStudentStage}>
                {getStageLabel(profile.educationalStage || '')}
              </Text>
            </View>

            <View style={styles.transcriptDivider} />

            <View style={styles.transcriptSection}>
              <Text style={styles.transcriptSectionTitle}>Scholar Score</Text>
              <Text style={styles.transcriptSectionValue}>
                {profile.scholarScore.toFixed(1)}
              </Text>
            </View>

            <View style={styles.transcriptRow}>
              <Text style={styles.transcriptLabel}>Focus Score</Text>
              <Text style={styles.transcriptValue}>{profile.focusScore.toFixed(1)} / 30</Text>
            </View>
            <View style={styles.transcriptRow}>
              <Text style={styles.transcriptLabel}>Mastery Score</Text>
              <Text style={styles.transcriptValue}>{profile.masteryScore.toFixed(1)} / 70</Text>
            </View>
            <View style={styles.transcriptRow}>
              <Text style={styles.transcriptLabel}>Completed Sessions</Text>
              <Text style={styles.transcriptValue}>{profile.totalSessions}</Text>
            </View>
            <View style={styles.transcriptRow}>
              <Text style={styles.transcriptLabel}>Recorded Study Time</Text>
              <Text style={styles.transcriptValue}>
                {formatHours(profile.totalStudySeconds)} ({formatStudyTime(profile.totalStudySeconds)})
              </Text>
            </View>
            <View style={styles.transcriptRow}>
              <Text style={styles.transcriptLabel}>Average Mastery</Text>
              <Text style={styles.transcriptValue}>{Math.round(profile.avgMastery)}%</Text>
            </View>
            <View style={styles.transcriptRow}>
              <Text style={styles.transcriptLabel}>Current Streak</Text>
              <Text style={styles.transcriptValue}>{profile.streak} days</Text>
            </View>

            <View style={styles.transcriptDivider} />

            <Text style={styles.transcriptSectionTitle}>Subject Performance</Text>
            <View style={styles.transcriptSubjects}>
              {mastery.map((m) => (
                <View key={m.subjectId} style={styles.transcriptSubjectRow}>
                  <Text style={styles.transcriptSubjectName}>{m.subjectName}</Text>
                  <View style={styles.transcriptSubjectBar}>
                    <ProgressBar
                      value={m.masteryPct}
                      max={100}
                      color={getMasteryColor(m.masteryPct)}
                      height={5}
                    />
                  </View>
                  <Text style={styles.transcriptSubjectPct}>{Math.round(m.masteryPct)}%</Text>
                </View>
              ))}
            </View>

            <View style={styles.transcriptDivider} />

            <Text style={styles.transcriptSectionTitle}>Scholar Score Progression</Text>
            <View style={styles.progressionRow}>
              {progression.length === 0 ? <Text style={styles.emptyText}>No completed sessions yet.</Text> : null}
              {progression.map((p) => (
                <View key={p.at} style={styles.progressionItem}>
                  <View style={[styles.progressionBar, { height: Math.max(4, (p.score / 100) * 60) }]} />
                  <Text style={styles.progressionValue}>{Math.round(p.score)}</Text>
                </View>
              ))}
            </View>
            {profile.evidenceSessions < 5 ? (
              <Text style={styles.emptyText}>
                Evidence {profile.evidenceSessions}/5 sessions — the Scholar Score counts in full after five assessed
                sessions (performance so far {profile.performanceScore.toFixed(1)}).
              </Text>
            ) : null}

            <View style={styles.transcriptDivider} />

            <Text style={styles.transcriptSectionTitle}>Competition</Text>
            <View style={styles.transcriptSessions}>
              {history.qualifications.length === 0 && history.entries.length === 0 ? (
                <Text style={styles.emptyText}>No competition participation yet.</Text>
              ) : null}
              {history.qualifications.map((q) => (
                <View key={`q-${q.season_name}`} style={styles.recordRow}>
                  <Text style={styles.recordTitle}>{q.season_name}</Text>
                  <Text style={styles.recordMeta} testID="record-qualification">
                    {q.status === 'qualified' ? 'QUALIFIED' : 'Not qualified'} · rank #{q.final_rank} of {q.field_size} ·
                    Scholar Score {Number(q.final_scholar_score).toFixed(1)}
                  </Text>
                </View>
              ))}
              {history.entries.map((e) => (
                <View key={`e-${e.season_name}-${e.round_name}`} style={styles.recordRow}>
                  <Text style={styles.recordTitle}>
                    {e.season_name} — {e.round_name}
                  </Text>
                  <Text style={styles.recordMeta} testID="record-round">
                    {e.status === 'submitted'
                      ? `Score ${Number(e.score).toFixed(1)} (${e.correct}/${e.total})${e.final_rank ? ` · final rank #${e.final_rank}` : ' · results pending'}${e.advanced ? ' · advanced' : ''}`
                      : e.status === 'expired'
                      ? 'Not submitted in time'
                      : 'In progress'}
                  </Text>
                </View>
              ))}
              {history.selections.map((sel) => (
                <View key={`s-${sel.opportunity_title}`} style={styles.recordRow}>
                  <Text style={styles.recordTitle}>{sel.opportunity_title}</Text>
                  <Text style={styles.recordMeta}>
                    {sel.status === 'awarded' ? 'Awarded' : sel.status === 'selected' ? 'Selected' : 'Not selected'} by{' '}
                    {sel.provider}
                  </Text>
                </View>
              ))}
            </View>

            <View style={styles.transcriptDivider} />

            <Text style={styles.transcriptSectionTitle}>Achievements</Text>
            <Text style={styles.emptyText}>
              {earnedAchievements.length === 0
                ? 'None earned yet.'
                : earnedAchievements.map((a) => a.name).join(' · ')}
            </Text>

            <View style={styles.transcriptDivider} />

            <Text style={styles.transcriptSectionTitle}>Session History</Text>
            <View style={styles.transcriptSessions}>
              {sessions.length === 0 ? (
                <Text style={styles.emptyText}>No study sessions recorded yet.</Text>
              ) : null}
              {sessions.map((s) => (
                <SessionHistoryRow key={s.id} session={s} showYear />
              ))}
            </View>
          </Card>
        </>
      )}

      {activeTab === 'achievements' && (
        <>
          <View style={styles.achievementSummary}>
            <Text style={styles.achievementSummaryText}>
              {earnedAchievements.length} of {achievements.all.length} earned
            </Text>
          </View>
          <View style={styles.achievementGrid}>
            {earnedAchievements.map((a) => {
              const Icon = ACHIEVEMENT_ICONS[a.icon] || Award;
              const tier = TIER_COLORS[a.tier] || TIER_COLORS.bronze;
              return (
                <View key={a.id} style={styles.achievementCard}>
                  <View style={[styles.achievementIcon, { backgroundColor: tier.bg }]}>
                    <Icon size={24} color={tier.color} strokeWidth={2} />
                  </View>
                  <Text style={styles.achievementName}>{a.name}</Text>
                  {a.description ? <Text style={styles.achievementDesc}>{a.description}</Text> : null}
                  <Badge label={a.tier.toUpperCase()} size="sm" backgroundColor={tier.bg} color={tier.color} />
                </View>
              );
            })}
          </View>

          <SectionHeader title="Locked" subtitle="Keep studying to unlock" />
          <View style={styles.achievementGrid}>
            {lockedAchievements.map((a) => {
              const Icon = ACHIEVEMENT_ICONS[a.icon] || Award;
              return (
                <View key={a.id} style={[styles.achievementCard, styles.achievementLocked]}>
                  <View style={[styles.achievementIcon, { backgroundColor: Colors.neutral[100] }]}>
                    <Icon size={24} color={Colors.neutral[400]} strokeWidth={2} />
                  </View>
                  <Text style={styles.achievementName}>{a.name}</Text>
                  {a.description ? <Text style={styles.achievementDesc}>{a.description}</Text> : null}
                </View>
              );
            })}
          </View>
        </>
      )}

      {activeTab === 'friends' && (
        <SocialPanel
          friendCode={profile.friendCode}
          friends={friends}
          challenges={challenges}
          onChanged={query.reload}
        />
      )}

      <View style={styles.trustNote}>
        <Shield size={14} color={Colors.neutral[400]} strokeWidth={2} />
        <Text style={styles.trustNoteText}>
          Scores come only from your recorded study sessions and assessments.
        </Text>
      </View>

      <View style={styles.accountCard}>
        <Text style={styles.accountLabel}>Signed in as</Text>
        <Text style={styles.accountEmail}>{user?.email ?? '—'}</Text>
        {signOutError ? <Text style={styles.accountError}>{signOutError}</Text> : null}
        <TouchableOpacity
          style={styles.signOutButton}
          onPress={() => {
            setSignOutError(null);
            signOut().catch((e) => setSignOutError(e instanceof Error ? e.message : String(e)));
          }}
          activeOpacity={0.85}
        >
          <Text style={styles.signOutText}>SIGN OUT</Text>
        </TouchableOpacity>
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

function getMasteryColor(pct: number): string {
  if (pct >= 85) return Colors.success[500];
  if (pct >= 75) return Colors.primary[500];
  if (pct >= 60) return Colors.warning[500];
  return Colors.error[500];
}

const styles = StyleSheet.create({
  editButton: {
    borderRadius: Radius.md,
    borderWidth: 1.5,
    borderColor: Colors.neutral[200],
    paddingVertical: 6,
    paddingHorizontal: 12,
    alignSelf: 'flex-start',
  },
  editButtonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 12,
    color: Colors.neutral[700],
    letterSpacing: 0.5,
  },
  progressionRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    minHeight: 80,
    marginBottom: Spacing.sm,
  },
  progressionItem: {
    alignItems: 'center',
    gap: 2,
  },
  progressionBar: {
    width: 14,
    borderRadius: 4,
    backgroundColor: Colors.primary[400],
  },
  progressionValue: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 10,
    color: Colors.neutral[500],
  },
  recordRow: {
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: Colors.neutral[100],
  },
  recordTitle: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.neutral[900],
  },
  recordMeta: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[600],
    marginTop: 2,
  },
  emptyText: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[500],
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },
  topicMasteryText: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 11,
    color: Colors.neutral[500],
    marginLeft: Spacing.sm,
    marginBottom: 6,
  },
  container: {
    flex: 1,
    backgroundColor: Colors.neutral[50],
  },
  content: {
    padding: Spacing.md,
    paddingTop: Platform.OS === 'web' ? Spacing.lg : Spacing.xl,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 15,
    color: Colors.neutral[400],
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: Spacing.md,
  },
  avatarContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.primary[600],
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 28,
    color: Colors.neutral[0],
  },
  profileInfo: {
    flex: 1,
  },
  profileName: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 22,
    color: Colors.neutral[900],
  },
  profileCountry: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 14,
    color: Colors.neutral[500],
    marginTop: 2,
  },
  stageRow: {
    marginTop: 6,
  },
  proBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.warning[50],
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.warning[200],
    marginBottom: Spacing.md,
  },
  proBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  proBannerTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 14,
    color: Colors.warning[800],
  },
  proBannerSubtitle: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.warning[600],
    marginTop: 2,
  },
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: Colors.neutral[200],
    borderRadius: Radius.lg,
    padding: 4,
    marginBottom: Spacing.lg,
  },
  tab: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: Radius.md,
    alignItems: 'center',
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
    fontSize: 12,
    color: Colors.neutral[500],
  },
  tabTextActive: {
    color: Colors.primary[600],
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
    gap: 12,
  },
  scoreStatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  scoreStatValue: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 17,
    color: Colors.neutral[900],
  },
  scoreStatLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.neutral[500],
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  statBox: {
    flex: 1,
    minWidth: '47%',
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    padding: Spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    gap: 4,
  },
  statBoxValue: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 20,
    color: Colors.neutral[900],
  },
  statBoxLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 11,
    color: Colors.neutral[500],
  },
  sectionSpacing: {
    marginBottom: Spacing.lg,
  },
  masteryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    gap: 10,
  },
  masterySubject: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 14,
    color: Colors.neutral[700],
    width: 100,
  },
  masteryBarContainer: {
    flex: 1,
  },
  masteryPct: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 14,
    color: Colors.neutral[900],
    width: 40,
    textAlign: 'right',
  },
  sessionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.neutral[100],
  },
  sessionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sessionDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.primary[400],
  },
  sessionSubject: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[900],
  },
  sessionDate: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    marginTop: 1,
  },
  sessionRight: {
    alignItems: 'flex-end',
  },
  sessionScore: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.primary[600],
  },
  sessionScoreLabel: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 10,
    color: Colors.neutral[400],
  },
  transcriptHeader: {
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  transcriptSeal: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.primary[50],
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  transcriptTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 20,
    color: Colors.neutral[900],
  },
  transcriptSubtitle: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.primary[600],
    marginTop: 2,
  },
  transcriptNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.neutral[100],
    borderRadius: Radius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.md,
  },
  transcriptNoteText: {
    flex: 1,
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 11,
    color: Colors.neutral[500],
    lineHeight: 16,
  },
  transcriptCard: {
    marginBottom: Spacing.lg,
  },
  transcriptStudentInfo: {
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  transcriptStudentName: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 20,
    color: Colors.neutral[900],
  },
  transcriptStudentCountry: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 14,
    color: Colors.neutral[500],
    marginTop: 2,
  },
  transcriptStudentStage: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.primary[600],
    marginTop: 4,
  },
  transcriptDivider: {
    height: 1,
    backgroundColor: Colors.neutral[200],
    marginVertical: Spacing.md,
  },
  transcriptSection: {
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  transcriptSectionTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 14,
    color: Colors.neutral[900],
    marginBottom: Spacing.sm,
  },
  transcriptSectionValue: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 36,
    color: Colors.primary[600],
  },
  transcriptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  transcriptLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.neutral[500],
  },
  transcriptValue: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.neutral[900],
  },
  transcriptSubjects: {
    gap: 8,
  },
  transcriptSubjectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  transcriptSubjectName: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.neutral[700],
    width: 110,
  },
  transcriptSubjectBar: {
    flex: 1,
  },
  transcriptSubjectPct: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 13,
    color: Colors.neutral[900],
    width: 40,
    textAlign: 'right',
  },
  transcriptSessions: {
    gap: 8,
  },
  transcriptSessionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: Colors.neutral[100],
  },
  transcriptSessionSubject: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.neutral[700],
  },
  transcriptSessionDate: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 11,
    color: Colors.neutral[400],
    marginTop: 1,
  },
  transcriptSessionScore: {
    alignItems: 'flex-end',
  },
  transcriptSessionScoreValue: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 15,
    color: Colors.primary[600],
  },
  transcriptSessionAccuracy: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 10,
    color: Colors.neutral[400],
  },
  achievementSummary: {
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  achievementSummaryText: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[600],
  },
  achievementGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  achievementCard: {
    width: '48%',
    minWidth: 150,
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    padding: Spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    gap: 6,
  },
  achievementLocked: {
    opacity: 0.6,
  },
  achievementIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  achievementName: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.neutral[900],
    textAlign: 'center',
  },
  achievementDesc: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 11,
    color: Colors.neutral[500],
    textAlign: 'center',
    lineHeight: 15,
  },
  friendsSection: {
    marginBottom: Spacing.lg,
  },
  friendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.neutral[100],
    gap: 10,
  },
  friendAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.accent[100],
    justifyContent: 'center',
    alignItems: 'center',
  },
  friendAvatarText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.accent[700],
  },
  friendInfo: {
    flex: 1,
  },
  friendName: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[900],
  },
  friendMeta: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 11,
    color: Colors.neutral[500],
    marginTop: 1,
  },
  friendRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  friendScore: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 15,
    color: Colors.primary[600],
  },
  challengeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.neutral[100],
  },
  challengeInfo: {
    flex: 1,
  },
  challengeFriend: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[900],
  },
  challengeSubject: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    marginTop: 2,
  },
  challengeScores: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 8,
  },
  challengeScoreItem: {
    alignItems: 'center',
  },
  challengeScoreLabel: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 10,
    color: Colors.neutral[400],
  },
  challengeScoreValue: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.neutral[900],
  },
  challengeVs: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 11,
    color: Colors.neutral[400],
  },
  challengeWinner: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.success[600],
    marginTop: 4,
  },
  trustNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.neutral[100],
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  trustNoteText: {
    flex: 1,
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 11,
    color: Colors.neutral[500],
    lineHeight: 16,
  },
  bottomSpacer: {
    height: Spacing.xxl,
  },
  accountCard: {
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  accountLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.neutral[500],
  },
  accountEmail: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[900],
    marginTop: 2,
  },
  accountError: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.error[600],
    marginTop: Spacing.sm,
  },
  signOutButton: {
    marginTop: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    borderColor: Colors.neutral[200],
    paddingVertical: 10,
    alignItems: 'center',
  },
  signOutText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 13,
    color: Colors.neutral[700],
    letterSpacing: 0.5,
  },
});
