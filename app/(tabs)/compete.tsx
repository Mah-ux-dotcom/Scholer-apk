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
  TrendingUp,
  ChevronRight,
} from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useStudentData } from '@/lib/useStudentData';
import { useAsyncData } from '@/lib/useAsyncData';
import { Card, SectionHeader, Badge, ErrorState } from '@/components/ui';
import type {
  CompetitionRound,
  LeaderboardRow,
  LeaderboardScope,
  RoundLeaderboardRow,
  Season,
  Standing,
} from '@/lib/types';

const PHASE_BADGE: Record<string, { label: string; bg: string; color: string }> = {
  active: { label: 'ACTIVE', bg: Colors.success[100], color: Colors.success[700] },
  upcoming: { label: 'UPCOMING', bg: Colors.primary[50], color: Colors.primary[700] },
  ended: { label: 'ENDED', bg: Colors.neutral[100], color: Colors.neutral[600] },
  finalized: { label: 'RESULTS FINAL', bg: Colors.neutral[100], color: Colors.neutral[600] },
  cancelled: { label: 'CANCELLED', bg: Colors.error[100], color: Colors.error[700] },
};

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const rankText = (rank: number | null, field: number | null) =>
  rank ? `#${rank.toLocaleString()}${field ? ` of ${field.toLocaleString()}` : ''}` : '—';

export default function CompeteScreen() {
  const router = useRouter();
  const data = useStudentData();
  const [activeTab, setActiveTab] = useState<LeaderboardScope>('global');
  const [roundResults, setRoundResults] = useState<Record<string, RoundLeaderboardRow[] | string>>({});

  const query = useAsyncData(async () => {
    const settle = <T,>(p: Promise<T>) =>
      p.then((value) => ({ value, error: null as string | null })).catch((e: unknown) => ({
        value: null as T | null,
        error: e instanceof Error ? e.message : String(e),
      }));
    const [overview, global, national, friends] = await Promise.all([
      data.getCompetitionOverview(),
      settle(data.getLeaderboard('global')),
      settle(data.getLeaderboard('national')),
      settle(data.getLeaderboard('friends')),
    ]);
    return { overview, boards: { global, national, friends } };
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

  const { overview, boards } = query.data;
  const { standing, season, rounds } = overview;
  const board = boards[activeTab];
  const rows = board.value ?? [];
  const topThree = rows.slice(0, 3);
  const restRows = rows.slice(3);

  const toggleRoundResults = async (roundId: string) => {
    if (roundResults[roundId]) {
      setRoundResults(({ [roundId]: _removed, ...rest }) => rest);
      return;
    }
    try {
      const results = await data.getRoundLeaderboard(roundId);
      setRoundResults((prev) => ({ ...prev, [roundId]: results }));
    } catch (e) {
      setRoundResults((prev) => ({ ...prev, [roundId]: e instanceof Error ? e.message : String(e) }));
    }
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={query.refreshing} onRefresh={query.refresh} />}
    >
      {query.error ? <ErrorState compact message={query.error.message} onRetry={query.reload} /> : null}
      <Text style={styles.pageTitle}>Compete</Text>
      <Text style={styles.pageSubtitle}>Rankings reflect demonstrated academic performance</Text>

      <PerformanceCard standing={standing} onEditProfile={() => router.push('/edit-profile')} />

      {season ? (
        <SeasonCard
          season={season}
          rounds={rounds}
          onOpportunities={() => router.push('/opportunities')}
        />
      ) : (
        <View style={styles.competitionCard}>
          <View style={styles.competitionHeader}>
            <View style={styles.competitionIcon}>
              <Trophy size={20} color={Colors.warning[500]} strokeWidth={2} />
            </View>
            <View style={styles.competitionInfo}>
              <Text style={styles.competitionName}>No competition season yet</Text>
              <Text style={styles.competitionSeason}>
                Your Scholar Score and rankings still update as you study. Seasons appear here when they open.
              </Text>
            </View>
          </View>
        </View>
      )}

      {rounds.length > 0 ? (
        <View style={styles.sectionBlock}>
          <SectionHeader title="Competition Rounds" subtitle="Graded on the server. Purchases never affect results." />
          {rounds.map((round) => (
            <RoundCard
              key={round.id}
              round={round}
              results={roundResults[round.id]}
              onEnter={() => router.push(`/round?roundId=${encodeURIComponent(round.id)}`)}
              onToggleResults={() => toggleRoundResults(round.id)}
            />
          ))}
        </View>
      ) : null}

      <SectionHeader title="Leaderboard" subtitle="Real students ranked by Scholar Score" />
      <View style={styles.tabContainer}>
        {(
          [
            { id: 'global', label: 'Global', Icon: Globe },
            { id: 'national', label: 'National', Icon: Flag },
            { id: 'friends', label: 'Friends', Icon: Users },
          ] as const
        ).map(({ id, label, Icon }) => (
          <TouchableOpacity
            key={id}
            style={[styles.tab, activeTab === id && styles.tabActive]}
            onPress={() => setActiveTab(id)}
            accessibilityRole="button"
            accessibilityLabel={`${label} leaderboard`}
          >
            <Icon size={16} color={activeTab === id ? Colors.primary[600] : Colors.neutral[400]} strokeWidth={2} />
            <Text style={[styles.tabText, activeTab === id && styles.tabTextActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {board.error ? (
        <View style={styles.emptyBoard}>
          <Text style={styles.emptyBoardText}>{board.error}</Text>
          {activeTab === 'national' ? (
            <TouchableOpacity style={styles.notQualifiedButton} onPress={() => router.push('/edit-profile')}>
              <Text style={styles.notQualifiedButtonText}>SET YOUR COUNTRY</Text>
              <ArrowRight size={16} color={Colors.primary[600]} strokeWidth={2.5} />
            </TouchableOpacity>
          ) : null}
        </View>
      ) : rows.length === 0 || (activeTab === 'friends' && rows.length === 1) ? (
        <View style={styles.emptyBoard}>
          <Text style={styles.emptyBoardText}>
            {activeTab === 'friends'
              ? 'Add friends from your profile to compare progress.'
              : 'No students are ranked yet. Complete an assessed session to appear here.'}
          </Text>
        </View>
      ) : (
        <>
          <Text style={styles.fieldNote} testID={`board-${activeTab}-count`}>
            {activeTab === 'friends'
              ? `You and ${rows.length - 1} friend${rows.length === 2 ? '' : 's'}`
              : `${(activeTab === 'global' ? standing.global_field : standing.national_field ?? rows.length).toLocaleString()} ranked student${
                  (activeTab === 'global' ? standing.global_field : standing.national_field) === 1 ? '' : 's'
                }`}
          </Text>
          {topThree.length > 0 ? (
            <View style={styles.podiumContainer}>
              {topThree.map((entry, i) => (
                <View
                  key={`${entry.rank}-${entry.display_name}`}
                  style={[
                    styles.podiumBlock,
                    i === 0 && styles.podiumFirst,
                    i === 1 && styles.podiumSecond,
                    i === 2 && styles.podiumThird,
                    entry.is_me && styles.podiumMe,
                  ]}
                >
                  <Text style={styles.podiumEmoji}>{i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉'}</Text>
                  <Text style={styles.podiumName} numberOfLines={1}>
                    {entry.display_name}
                    {entry.is_me ? ' (You)' : ''}
                  </Text>
                  <Text style={styles.podiumScore}>{Number(entry.scholar_score).toFixed(1)}</Text>
                </View>
              ))}
            </View>
          ) : null}
          {restRows.length > 0 ? (
            <Card padding={Spacing.sm} style={styles.leaderboardCard}>
              {restRows.map((entry) => (
                <LeaderboardLine key={`${entry.rank}-${entry.display_name}`} entry={entry} />
              ))}
            </Card>
          ) : null}
        </>
      )}

      <View style={styles.trustNote}>
        <Text style={styles.trustNoteText}>
          Rankings come only from server-recorded study sessions and assessments. Purchases, Pro and social activity
          never change your rank.
        </Text>
      </View>

      <View style={styles.bottomSpacer} />
    </ScrollView>
  );
}

function PerformanceCard({ standing, onEditProfile }: { standing: Standing; onEditProfile: () => void }) {
  const evidenceShort = standing.evidence_sessions < standing.evidence_required;
  return (
    <View style={styles.performanceCard}>
      <View style={styles.performanceHeader}>
        <Text style={styles.performanceTitle}>Your Performance</Text>
        <Badge label="YOUR REAL DATA" backgroundColor={Colors.success[100]} color={Colors.success[700]} />
      </View>
      <View style={styles.performanceRow}>
        <View style={styles.performanceItem}>
          <TrendingUp size={16} color={Colors.primary[500]} strokeWidth={2} />
          <Text style={styles.performanceValue} testID="compete-scholar-score">
            {Number(standing.scholar_score).toFixed(1)}
          </Text>
          <Text style={styles.performanceLabel}>Scholar Score</Text>
        </View>
        <View style={styles.performanceItem}>
          <Globe size={16} color={Colors.primary[600]} strokeWidth={2} />
          <Text style={styles.performanceValue} testID="compete-global-rank">
            {standing.global_rank ? `#${standing.global_rank.toLocaleString()}` : '—'}
          </Text>
          <Text style={styles.performanceLabel}>Global Rank</Text>
        </View>
        <View style={styles.performanceItem}>
          <Flag size={16} color={Colors.accent[500]} strokeWidth={2} />
          <Text style={styles.performanceValue} testID="compete-national-rank">
            {standing.national_rank ? `#${standing.national_rank.toLocaleString()}` : '—'}
          </Text>
          <Text style={styles.performanceLabel}>National Rank</Text>
        </View>
      </View>
      <Text style={styles.performanceNote}>
        {standing.ranked
          ? `Global ${rankText(standing.global_rank, standing.global_field)}` +
            (standing.national_rank ? ` · National ${rankText(standing.national_rank, standing.national_field)}` : '')
          : standing.not_ranked_reason ?? 'Not ranked yet.'}
      </Text>
      {evidenceShort ? (
        <Text style={styles.performanceNote}>
          Evidence: {standing.evidence_sessions} of {standing.evidence_required} sessions. Your Scholar Score counts in
          full after {standing.evidence_required} assessed sessions (performance so far:{' '}
          {Number(standing.performance_score).toFixed(1)}).
        </Text>
      ) : null}
      {!standing.country_code ? (
        <TouchableOpacity onPress={onEditProfile}>
          <Text style={styles.linkText}>Set your country to join the national leaderboard</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const STATUS_COPY: Record<string, (s: Season) => { title: string; body: string; tone: 'good' | 'neutral' | 'warn' }> = {
  qualifying: (s) => ({
    title: 'QUALIFYING',
    body: `You are inside the Top ${s.qualification_cutoff_rank.toLocaleString()} (${rankText(s.my.season_rank, s.my.field_size)}). Final qualification is decided when the season ends.`,
    tone: 'good',
  }),
  outside_cutoff: (s) => ({
    title: 'NOT QUALIFYING YET',
    body: `${rankText(s.my.season_rank, s.my.field_size)} · ${Number(s.my.points_to_cutoff ?? 0).toFixed(1)} Scholar Score points to reach the Top ${s.qualification_cutoff_rank.toLocaleString()}.`,
    tone: 'warn',
  }),
  forming: (s) => ({
    title: 'COMPETITION FORMING',
    body: `${(s.my.field_size ?? 0).toLocaleString()} student${s.my.field_size === 1 ? ' is' : 's are'} ranked so far — fewer than the ${s.qualification_cutoff_rank.toLocaleString()} qualifying places, so no cutoff applies yet. Keep building your record.`,
    tone: 'neutral',
  }),
  building_eligibility: (s) => ({ title: 'BUILDING ELIGIBILITY', body: s.my.reason ?? '', tone: 'neutral' }),
  below_minimum: (s) => ({ title: 'BELOW MINIMUM SCORE', body: s.my.reason ?? '', tone: 'warn' }),
  not_eligible: (s) => ({ title: 'NOT ELIGIBLE', body: s.my.reason ?? '', tone: 'warn' }),
  upcoming: (s) => ({ title: 'STARTS SOON', body: `This season opens on ${formatDate(s.starts_at)}.`, tone: 'neutral' }),
  awaiting_results: () => ({ title: 'AWAITING RESULTS', body: 'The season has ended. Qualification results are being finalized.', tone: 'neutral' }),
  qualified: (s) => ({
    title: 'QUALIFIED',
    body: `You qualified for the next competition stage (${rankText(s.my.season_rank, s.my.field_size)}). Qualifying is not the same as being selected for or awarded an opportunity.`,
    tone: 'good',
  }),
  not_qualified: () => ({
    title: 'NOT QUALIFIED THIS SEASON',
    body: 'Your academic record stays with you. Keep improving your Scholar Score for future seasons and explore opportunities you may be eligible for.',
    tone: 'neutral',
  }),
  did_not_participate: () => ({ title: 'DID NOT TAKE PART', body: 'You were not ranked in this season. Future seasons are open to you.', tone: 'neutral' }),
  cancelled: () => ({ title: 'CANCELLED', body: 'This season was cancelled.', tone: 'neutral' }),
};

function SeasonCard({
  season,
  rounds,
  onOpportunities,
}: {
  season: Season;
  rounds: CompetitionRound[];
  onOpportunities: () => void;
}) {
  const phase = PHASE_BADGE[season.phase] ?? PHASE_BADGE.active;
  const copy = (STATUS_COPY[season.my.status] ?? STATUS_COPY.forming)(season);
  const toneStyle =
    copy.tone === 'good' ? styles.statusGood : copy.tone === 'warn' ? styles.statusWarn : styles.statusNeutral;
  const nextRound = rounds.find((r) => r.phase === 'active' || r.phase === 'upcoming');
  const showSupport = ['not_qualified', 'outside_cutoff', 'below_minimum', 'did_not_participate'].includes(season.my.status);

  return (
    <View style={styles.competitionCard} testID="season-card">
      <View style={styles.competitionHeader}>
        <View style={styles.competitionIcon}>
          <Trophy size={20} color={Colors.warning[500]} strokeWidth={2} />
        </View>
        <View style={styles.competitionInfo}>
          <Text style={styles.competitionName}>{season.name}</Text>
          <Text style={styles.competitionSeason}>
            {formatDate(season.starts_at)} – {formatDate(season.ends_at)}
          </Text>
        </View>
        <View style={styles.badgeColumn}>
          <Badge label={phase.label} backgroundColor={phase.bg} color={phase.color} />
          {season.is_demo ? (
            <Badge label="DEMO" backgroundColor={Colors.warning[100]} color={Colors.warning[700]} />
          ) : null}
        </View>
      </View>
      {season.description ? <Text style={styles.seasonDescription}>{season.description}</Text> : null}

      <View style={[styles.statusBox, toneStyle]}>
        <Text style={styles.statusTitle} testID="season-status">
          {copy.title}
        </Text>
        <Text style={styles.statusBody}>{copy.body}</Text>
      </View>

      <View style={styles.funnelContainer}>
        <View style={styles.funnelStep}>
          <View style={styles.funnelCircle}>
            <Users size={14} color={Colors.primary[600]} strokeWidth={2} />
          </View>
          <Text style={styles.funnelLabel}>Season rankings</Text>
          <Text style={styles.funnelValue}>{(season.my.field_size ?? 0).toLocaleString()} ranked</Text>
        </View>
        <View style={styles.funnelConnector} />
        <View style={styles.funnelStep}>
          <View style={[styles.funnelCircle, { backgroundColor: Colors.accent[100] }]}>
            <Target size={14} color={Colors.accent[600]} strokeWidth={2} />
          </View>
          <Text style={styles.funnelLabel}>Qualifiers</Text>
          <Text style={styles.funnelValue}>Top {season.qualification_cutoff_rank.toLocaleString()}</Text>
        </View>
        <View style={styles.funnelConnector} />
        <View style={styles.funnelStep}>
          <View style={[styles.funnelCircle, { backgroundColor: Colors.warning[100] }]}>
            <Trophy size={14} color={Colors.warning[600]} strokeWidth={2} />
          </View>
          <Text style={styles.funnelLabel}>Rounds</Text>
          <Text style={styles.funnelValue}>
            {rounds.length > 0 ? `${rounds.length} stage${rounds.length === 1 ? '' : 's'}` : 'To be announced'}
          </Text>
        </View>
      </View>

      <Text style={styles.nextStage}>
        {nextRound
          ? `Next stage: ${nextRound.name} (${nextRound.phase === 'active' ? 'open now' : `opens ${formatDate(nextRound.starts_at)}`})`
          : `Rankings need at least ${season.min_season_sessions} completed session${season.min_season_sessions === 1 ? '' : 's'} this season.`}
      </Text>
      <Text style={styles.seasonFootnote}>
        Qualifiers go on to further competition and screening. Top performers may be matched to eligible opportunities
        — qualifying does not guarantee funding or selection.
      </Text>

      {showSupport ? (
        <TouchableOpacity style={styles.notQualifiedButton} onPress={onOpportunities} activeOpacity={0.85}>
          <Text style={styles.notQualifiedButtonText}>EXPLORE OPPORTUNITIES</Text>
          <ArrowRight size={16} color={Colors.primary[600]} strokeWidth={2.5} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const ENTRY_RULE_TEXT: Record<CompetitionRound['entry_rule'], string> = {
  season_eligible: 'Open to students ranked this season',
  season_qualified: 'Season qualifiers only',
  advanced_from_previous: 'Students who advanced from the previous round',
};

function RoundCard({
  round,
  results,
  onEnter,
  onToggleResults,
}: {
  round: CompetitionRound;
  results: RoundLeaderboardRow[] | string | undefined;
  onEnter: () => void;
  onToggleResults: () => void;
}) {
  const phase = PHASE_BADGE[round.phase] ?? PHASE_BADGE.active;
  const entry = round.my_entry;
  const inProgress = entry?.status === 'in_progress';
  return (
    <Card padding={Spacing.md} style={styles.roundCard}>
      <View style={styles.roundHeader}>
        <Text style={styles.roundName}>{round.name}</Text>
        <Badge label={phase.label} backgroundColor={phase.bg} color={phase.color} />
      </View>
      <Text style={styles.roundMeta}>
        {ENTRY_RULE_TEXT[round.entry_rule]} · {round.question_count} questions · {Math.round(round.time_limit_sec / 60)} min
        {round.subject ? ` · ${round.subject}` : ''}
      </Text>
      <Text style={styles.roundMeta}>
        {formatDate(round.starts_at)} – {formatDate(round.ends_at)} · {round.participants} submitted
        {round.advance_top_n ? ` · Top ${round.advance_top_n} advance` : ''}
      </Text>

      {entry && entry.status === 'submitted' ? (
        <Text style={styles.roundResult} testID={`round-result-${round.stage_order}`}>
          Your score {Number(entry.score).toFixed(1)} ({entry.correct}/{entry.total}) ·{' '}
          {entry.final_rank ? `Final rank #${entry.final_rank}` : `Provisional rank #${entry.provisional_rank}`}
          {entry.advanced ? ' · ADVANCED' : ''}
        </Text>
      ) : entry?.status === 'expired' ? (
        <Text style={styles.roundBlocked}>Your attempt expired before it was submitted.</Text>
      ) : null}

      {round.can_enter ? (
        <TouchableOpacity style={styles.roundButton} onPress={onEnter} activeOpacity={0.85}>
          <Text style={styles.roundButtonText}>{inProgress ? 'RESUME ROUND' : 'ENTER ROUND'}</Text>
          <ChevronRight size={16} color={Colors.neutral[0]} strokeWidth={2.5} />
        </TouchableOpacity>
      ) : round.block_reason && !entry ? (
        <Text style={styles.roundBlocked}>{round.block_reason}</Text>
      ) : null}

      {round.participants > 0 ? (
        <TouchableOpacity onPress={onToggleResults}>
          <Text style={styles.linkText}>{results ? 'Hide results' : 'View round results'}</Text>
        </TouchableOpacity>
      ) : null}
      {typeof results === 'string' ? <Text style={styles.roundBlocked}>{results}</Text> : null}
      {Array.isArray(results)
        ? results.map((r) => (
            <View key={`${r.rank}-${r.display_name}`} style={[styles.leaderboardRow, r.is_me && styles.leaderboardRowMe]}>
              <View style={styles.rankContainer}>
                <Text style={[styles.rankNumber, r.is_me && styles.rankNumberMe]}>{r.rank}</Text>
              </View>
              <View style={styles.leaderboardInfo}>
                <Text style={[styles.leaderboardName, r.is_me && styles.leaderboardNameMe]}>
                  {r.display_name}
                  {r.is_me ? ' (You)' : ''}
                </Text>
                <Text style={styles.leaderboardCountry}>
                  {countryCodeToEmoji(r.country_code)} {r.advanced ? 'Advanced' : ''}
                </Text>
              </View>
              <Text style={styles.leaderboardScore}>{Number(r.score).toFixed(1)}</Text>
            </View>
          ))
        : null}
    </Card>
  );
}

function LeaderboardLine({ entry }: { entry: LeaderboardRow }) {
  return (
    <View style={[styles.leaderboardRow, entry.is_me && styles.leaderboardRowMe]}>
      <View style={styles.rankContainer}>
        <Text style={[styles.rankNumber, entry.is_me && styles.rankNumberMe]}>{entry.rank}</Text>
      </View>
      <View style={styles.leaderboardInfo}>
        <Text style={[styles.leaderboardName, entry.is_me && styles.leaderboardNameMe]}>
          {entry.display_name}
          {entry.is_me ? ' (You)' : ''}
        </Text>
        <Text style={styles.leaderboardCountry}>
          {countryCodeToEmoji(entry.country_code)} {entry.country} · {entry.sessions} sessions
        </Text>
      </View>
      <Text style={[styles.leaderboardScore, entry.is_me && styles.leaderboardScoreMe]}>
        {Number(entry.scholar_score).toFixed(1)}
      </Text>
    </View>
  );
}

function countryCodeToEmoji(code: string | null | undefined): string {
  if (!code || code.length !== 2) return '🌍';
  return String.fromCodePoint(...code.toUpperCase().split('').map((char) => 127397 + char.charCodeAt(0)));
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
  sectionBlock: {
    marginBottom: Spacing.lg,
  },
  badgeColumn: {
    alignItems: 'flex-end',
    gap: 4,
  },
  seasonDescription: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[600],
    marginBottom: Spacing.md,
    lineHeight: 19,
  },
  statusBox: {
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    borderWidth: 1,
  },
  statusGood: {
    backgroundColor: Colors.success[50],
    borderColor: Colors.success[200],
  },
  statusWarn: {
    backgroundColor: Colors.warning[50],
    borderColor: Colors.warning[200],
  },
  statusNeutral: {
    backgroundColor: Colors.primary[50],
    borderColor: Colors.primary[200],
  },
  statusTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 13,
    color: Colors.neutral[900],
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  statusBody: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[700],
    lineHeight: 19,
  },
  nextStage: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.neutral[800],
    marginTop: Spacing.sm,
  },
  seasonFootnote: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 11,
    color: Colors.neutral[500],
    marginTop: Spacing.sm,
    lineHeight: 16,
  },
  linkText: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.primary[600],
    marginTop: Spacing.sm,
  },
  roundCard: {
    marginBottom: Spacing.sm,
  },
  roundHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  roundName: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 15,
    color: Colors.neutral[900],
  },
  roundMeta: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    marginTop: 2,
  },
  roundResult: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.success[700],
    marginTop: Spacing.sm,
  },
  roundBlocked: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    marginTop: Spacing.sm,
  },
  roundButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: Spacing.md,
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.md,
    paddingVertical: 10,
  },
  roundButtonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 13,
    color: Colors.neutral[0],
    letterSpacing: 0.5,
  },
  emptyBoard: {
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    padding: Spacing.lg,
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  emptyBoardText: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[500],
    textAlign: 'center',
    lineHeight: 19,
  },
  fieldNote: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.neutral[500],
    marginBottom: Spacing.sm,
  },
  podiumMe: {
    borderColor: Colors.primary[400],
    borderWidth: 2,
  },
});
