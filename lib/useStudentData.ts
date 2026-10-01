import { supabase } from './supabase';
import type {
  Subject,
  Topic,
  StudySession,
  AssessmentAnswer,
  MasteryRecord,
  Achievement,
  StudentProfile,
  LeaderboardRow,
  LeaderboardScope,
  CompetitionOverview,
  StartedRound,
  RoundSubmission,
  RoundLeaderboardRow,
  CompetitionHistory,
  OpportunityMatch,
  FriendRow,
  ChallengeRow,
  ChallengeMetric,
  StudyMode,
} from './types';
import type {
  Assessment,
  AssessmentKind,
  AssessmentResponse,
  GradeResult,
} from './assessment';
import { sessionMetrics, type SessionDraft } from './activeSession';
import { currentStreak, localDateKey } from './scoring';
import { actionMessage } from './errors';

/**
 * SCHOLAR data access (Phase 2: authenticated, server-authoritative).
 *
 * Every function lives at module scope, so `useStudentData()` returns the
 * same object on every render and can safely be used in hook dependencies.
 * Row Level Security scopes every query to the signed-in student; academic
 * results are only ever written by server functions (see
 * supabase/migrations/*_phase2_auth_security.sql). Supabase errors are thrown
 * as DataError instead of being swallowed.
 */

export class DataError extends Error {
  constructor(action: string, cause?: { message?: string } | null) {
    // Server-raised messages are shown; database internals never are.
    super(cause?.message ? actionMessage(action, cause) : action);
    this.name = 'DataError';
    // Developers see the real Supabase error in the Metro / browser console.
    if (cause && (globalThis as { __DEV__?: boolean }).__DEV__) console.warn(`[SCHOLAR] ${action}:`, cause);
  }
}

interface QueryResult<T> {
  data: T | null;
  error: { message: string } | null;
}

function unwrap<T>(action: string, result: QueryResult<T>): T {
  if (result.error) throw new DataError(action, result.error);
  if (result.data === null) throw new DataError(action, { message: 'No data returned' });
  return result.data;
}

// ── Change tracking ─────────────────────────────────────────────────────────
// Incremented whenever the student's data is written (or the signed-in user
// changes), so screens know when cached data is stale (see useAsyncData).

let dataVersion = 0;

export function getDataVersion(): number {
  return dataVersion;
}

export function markDataChanged(): void {
  dataVersion += 1;
}

// ── Profile ─────────────────────────────────────────────────────────────────

/** Sessions recorded by the server-authoritative (Phase 2) engine. */
const ENGINE_VERSION = 2;

interface ProfileRow {
  display_name: string;
  country: string;
  country_code: string;
  educational_stage: string;
  next_goal_score: number;
  target_opportunity: string;
  target_required_score: number;
  friend_code: string;
  show_on_leaderboards: boolean;
}

interface StatsRow {
  scholar_score: number;
  focus_score: number;
  mastery_score: number;
  avg_mastery: number;
  streak: number;
  last_study_date: string | null;
  total_sessions: number;
  total_study_seconds: number;
  performance_score: number;
  evidence_sessions: number;
}

/** The signed-in student's profile and server-derived statistics. */
async function getProfile(): Promise<StudentProfile> {
  const [profileRes, statsRes] = await Promise.all([
    supabase.from('student_profiles').select('*').maybeSingle(),
    supabase.from('student_stats').select('*').maybeSingle(),
  ]);
  if (profileRes.error) throw new DataError('Could not load your profile', profileRes.error);
  if (statsRes.error) throw new DataError('Could not load your statistics', statsRes.error);
  const profile = profileRes.data as ProfileRow | null;
  if (!profile) throw new DataError('Your student profile was not found. Try signing out and in again.');
  const stats = statsRes.data as StatsRow | null;

  const lastStudyDate = stats?.last_study_date ?? null;
  return {
    name: profile.display_name,
    country: profile.country,
    countryCode: profile.country_code,
    educationalStage: profile.educational_stage,
    scholarScore: Number(stats?.scholar_score ?? 0),
    focusScore: Number(stats?.focus_score ?? 0),
    masteryScore: Number(stats?.mastery_score ?? 0),
    avgMastery: Number(stats?.avg_mastery ?? 0),
    streak: currentStreak(stats?.streak ?? 0, lastStudyDate, localDateKey()),
    lastStudyDate,
    totalSessions: stats?.total_sessions ?? 0,
    totalStudySeconds: Number(stats?.total_study_seconds ?? 0),
    friendCode: profile.friend_code,
    showOnLeaderboards: profile.show_on_leaderboards,
    performanceScore: Number(stats?.performance_score ?? 0),
    evidenceSessions: stats?.evidence_sessions ?? 0,
    nextGoalScore: Number(profile.next_goal_score),
    targetOpportunity: profile.target_opportunity,
    targetRequiredScore: Number(profile.target_required_score),
  };
}

export type ProfileUpdate = Partial<
  Pick<
    StudentProfile,
    | 'name'
    | 'country'
    | 'countryCode'
    | 'educationalStage'
    | 'nextGoalScore'
    | 'targetOpportunity'
    | 'targetRequiredScore'
    | 'showOnLeaderboards'
  >
>;

/**
 * Updates the student's identity/preference fields. Scores, streak, totals
 * and Pro status are not client-editable (enforced by column privileges).
 */
async function updateProfile(updates: ProfileUpdate): Promise<void> {
  const columns: Record<string, string | number | undefined> = {
    display_name: updates.name,
    country: updates.country,
    country_code: updates.countryCode,
    educational_stage: updates.educationalStage,
    next_goal_score: updates.nextGoalScore,
    target_opportunity: updates.targetOpportunity,
    target_required_score: updates.targetRequiredScore,
  };
  const patch: Record<string, string | number | boolean> = Object.fromEntries(
    Object.entries(columns).filter(([, v]) => v !== undefined),
  ) as Record<string, string | number>;
  if (updates.showOnLeaderboards !== undefined) patch.show_on_leaderboards = updates.showOnLeaderboards;
  if (Object.keys(patch).length === 0) return;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new DataError('Could not update your profile', { message: 'You are not signed in' });
  const { error } = await supabase.from('student_profiles').update(patch).eq('user_id', auth.user.id);
  if (error) throw new DataError('Could not update your profile', error);
  markDataChanged();
}

// ── Catalogue ───────────────────────────────────────────────────────────────

async function getSubjects(): Promise<Subject[]> {
  return unwrap(
    'Could not load subjects',
    await supabase.from('subjects').select('*').order('sort_order'),
  ) as Subject[];
}

async function getTopics(subjectId: string): Promise<Topic[]> {
  return unwrap(
    'Could not load topics',
    await supabase.from('topics').select('*').eq('subject_id', subjectId).order('name'),
  ) as Topic[];
}

// ── Sessions & mastery (read: RLS limits every query to the student) ────────

/** Recorded sessions, newest first (includes ended-early). */
async function getSessionHistory(limit: number = 20): Promise<StudySession[]> {
  return unwrap(
    'Could not load your study sessions',
    await supabase
      .from('study_sessions')
      .select('*')
      .gte('engine_version', ENGINE_VERSION)
      .order('ended_at', { ascending: false })
      .limit(limit),
  ) as StudySession[];
}

/** Valid (completed) sessions completed on a local calendar date ('YYYY-MM-DD'). */
async function getSessionsOnDate(localDate: string): Promise<StudySession[]> {
  return unwrap(
    "Could not load today's sessions",
    await supabase
      .from('study_sessions')
      .select('*')
      .gte('engine_version', ENGINE_VERSION)
      .eq('completed', true)
      .eq('local_date', localDate)
      .order('ended_at', { ascending: false }),
  ) as StudySession[];
}

async function getSession(sessionId: string): Promise<StudySession> {
  const result = await supabase.from('study_sessions').select('*').eq('id', sessionId).maybeSingle();
  if (result.error) throw new DataError('Could not load this session', result.error);
  if (!result.data) throw new DataError('This session could not be found');
  return result.data as StudySession;
}

async function getSessionAnswers(sessionId: string): Promise<AssessmentAnswer[]> {
  return unwrap(
    'Could not load assessment answers',
    await supabase
      .from('assessment_answers')
      .select('*')
      .eq('session_id', sessionId)
      .order('position'),
  ) as AssessmentAnswer[];
}

/** Per-assessment mastery results, newest first. */
async function getMasteryEvents(limit: number = 300): Promise<MasteryRecord[]> {
  return unwrap(
    'Could not load mastery records',
    await supabase
      .from('mastery_records')
      .select('*')
      .not('session_id', 'is', null)
      .order('recorded_at', { ascending: false })
      .limit(limit),
  ) as MasteryRecord[];
}

// ── Study flow (writes: server functions only) ──────────────────────────────

async function rpc<T>(action: string, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new DataError(action, error);
  if (data === null || data === undefined) throw new DataError(action, { message: 'No data returned' });
  return data as T;
}

export interface StartedRun {
  runId: string;
  startedAt: string;
  plannedDurationMin: number;
  breakMin: number;
}

/** Starts a study session on the server (server clock, mode rules). */
async function startStudySession(input: {
  subjectId: string;
  topicId: string | null;
  mode: StudyMode;
  plannedMin: number;
}): Promise<StartedRun> {
  const r = await rpc<{ run_id: string; started_at: string; planned_duration_min: number; break_min: number }>(
    'Could not start your study session',
    'start_study_session',
    { p_subject_id: input.subjectId, p_topic_id: input.topicId, p_mode: input.mode, p_planned_min: input.plannedMin },
  );
  return {
    runId: r.run_id,
    startedAt: r.started_at,
    plannedDurationMin: r.planned_duration_min,
    breakMin: r.break_min,
  };
}

/** Asks the server for an assessment (questions without answer keys). */
async function startAssessment(runId: string, kind: AssessmentKind, topic: string | null): Promise<Assessment> {
  const r = await rpc<{
    attempt_id: string;
    kind: AssessmentKind;
    subject: string;
    topic: string | null;
    topic_question_count: number;
    questions: Assessment['questions'];
  }>('Could not prepare your assessment', 'start_assessment', { p_run_id: runId, p_kind: kind, p_topic: topic });
  return {
    attemptId: r.attempt_id,
    kind: r.kind,
    subject: r.subject,
    topic: r.topic,
    topicQuestionCount: r.topic_question_count,
    questions: r.questions,
  };
}

/** Submits the chosen options; the server grades them. */
async function gradeAssessment(attemptId: string, responses: AssessmentResponse[]): Promise<GradeResult> {
  const r = await rpc<{
    attempt_id: string;
    kind: AssessmentKind;
    correct: number;
    total: number;
    accuracy_pct: number;
    mastery_pct: number;
    passed: boolean;
  }>('Could not submit your assessment', 'grade_assessment', {
    p_attempt_id: attemptId,
    p_responses: responses.map((r) => ({
      question_id: r.questionId,
      chosen_display_index: r.chosenDisplayIndex,
      time_spent_sec: Math.round(r.timeSpentSec),
    })),
  });
  return {
    attemptId: r.attempt_id,
    kind: r.kind,
    correct: r.correct,
    total: r.total,
    accuracyPct: Number(r.accuracy_pct),
    masteryPct: Number(r.mastery_pct),
    passed: r.passed,
  };
}

function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Records the session after its assessment was graded. The client sends only
 * what it observed (timing, check-ins, exit attempts); the server validates it
 * and computes completion, Focus, Mastery, Session Score, Scholar Score and
 * streak. Safe to retry: a run can only be recorded once.
 */
async function recordSession(draft: SessionDraft): Promise<string> {
  const metrics = sessionMetrics(draft);
  const r = await rpc<{ session_id: string }>('Could not save your session', 'record_study_session', {
    p_run_id: draft.runId,
    p_timing: {
      actual_study_sec: metrics.actualStudySec,
      paused_sec: metrics.pausedSec,
      break_sec: metrics.breakSec,
      check_ins: draft.checkIns,
      exit_attempts: draft.exitAttempts,
    },
    p_timezone: deviceTimeZone(),
  });
  markDataChanged();
  return r.session_id;
}

// ── Reference / demo / social data (read-only) ──────────────────────────────

async function getAchievements(): Promise<{ all: Achievement[]; earned: string[] }> {
  const [allRes, earnedRes] = await Promise.all([
    supabase.from('achievements').select('*').eq('active', true).order('sort_order'),
    supabase.from('student_achievements').select('achievement_id'),
  ]);
  const all = unwrap('Could not load achievements', allRes) as Achievement[];
  const earned = (unwrap('Could not load achievements', earnedRes) as { achievement_id: string }[]).map(
    (r) => r.achievement_id,
  );
  return { all, earned };
}

// ── Competition, leaderboards, opportunities (server functions) ─────────────

/** Real leaderboard rows computed by the server (public fields only). */
async function getLeaderboard(scope: LeaderboardScope, limit: number = 50): Promise<LeaderboardRow[]> {
  return rpc<LeaderboardRow[]>('Could not load the leaderboard', 'get_leaderboard', { p_scope: scope, p_limit: limit });
}

/** The student's standing, the current season, its status and rounds. */
async function getCompetitionOverview(): Promise<CompetitionOverview> {
  return rpc<CompetitionOverview>('Could not load the competition', 'get_competition_overview', {});
}

async function startCompetitionRound(roundId: string): Promise<StartedRound> {
  return rpc<StartedRound>('Could not start this round', 'start_competition_round', { p_round_id: roundId });
}

/** Submits the chosen options; the server grades and ranks the entry. Safe to retry. */
async function submitCompetitionRound(
  roundId: string,
  responses: { questionId: string; chosenDisplayIndex: number }[],
): Promise<RoundSubmission> {
  const r = await rpc<RoundSubmission>('Could not submit this round', 'submit_competition_round', {
    p_round_id: roundId,
    p_responses: responses.map((x) => ({ question_id: x.questionId, chosen_display_index: x.chosenDisplayIndex })),
  });
  markDataChanged();
  return r;
}

async function getRoundLeaderboard(roundId: string): Promise<RoundLeaderboardRow[]> {
  return rpc<RoundLeaderboardRow[]>('Could not load round results', 'get_round_leaderboard', {
    p_round_id: roundId,
    p_limit: 50,
  });
}

async function getCompetitionHistory(): Promise<CompetitionHistory> {
  return rpc<CompetitionHistory>('Could not load your competition history', 'get_my_competition_history', {});
}

/** Open opportunities with the student's eligibility, computed by the server. */
async function getMyOpportunities(): Promise<OpportunityMatch[]> {
  return rpc<OpportunityMatch[]>('Could not load opportunities', 'get_my_opportunities', {});
}

// ── Friends & challenges (server functions) ────────────────────────────────

async function getFriends(): Promise<FriendRow[]> {
  return rpc<FriendRow[]>('Could not load friends', 'get_friends', {});
}

async function sendFriendRequest(friendCode: string): Promise<void> {
  await rpc('Could not send the friend request', 'send_friend_request', { p_friend_code: friendCode });
  markDataChanged();
}

async function respondFriendRequest(friendshipId: string, accept: boolean): Promise<void> {
  const { error } = await supabase.rpc('respond_friend_request', { p_friendship_id: friendshipId, p_accept: accept });
  if (error) throw new DataError('Could not respond to the request', error);
  markDataChanged();
}

async function removeFriend(friendshipId: string): Promise<void> {
  const { error } = await supabase.rpc('remove_friend', { p_friendship_id: friendshipId });
  if (error) throw new DataError('Could not remove this friend', error);
  markDataChanged();
}

async function getChallenges(): Promise<ChallengeRow[]> {
  return rpc<ChallengeRow[]>('Could not load challenges', 'get_my_challenges', {});
}

async function createChallenge(input: {
  title: string;
  metric: ChallengeMetric;
  target: number;
  subjectId: string | null;
  durationDays: number;
  inviteFriendshipIds: string[];
}): Promise<void> {
  await rpc('Could not create the challenge', 'create_study_challenge', {
    p_title: input.title,
    p_metric: input.metric,
    p_target: input.target,
    p_subject_id: input.subjectId,
    p_duration_days: input.durationDays,
    p_invite_friendship_ids: input.inviteFriendshipIds,
  });
  markDataChanged();
}

async function respondChallenge(challengeId: string, accept: boolean): Promise<void> {
  const { error } = await supabase.rpc('respond_study_challenge', { p_challenge_id: challengeId, p_accept: accept });
  if (error) throw new DataError('Could not respond to the challenge', error);
  markDataChanged();
}

async function finishChallenge(challengeId: string): Promise<void> {
  const { error } = await supabase.rpc('finish_study_challenge', { p_challenge_id: challengeId });
  if (error) throw new DataError('Could not finish the challenge', error);
  markDataChanged();
}

/** Scholar Score after each recorded session, oldest first (for progression). */
async function getScholarProgression(limit: number = 30): Promise<{ at: string; score: number }[]> {
  const rows = unwrap(
    'Could not load your Scholar Score history',
    await supabase
      .from('study_sessions')
      .select('ended_at, scholar_score_after')
      .gte('engine_version', ENGINE_VERSION)
      .eq('completed', true)
      .order('ended_at', { ascending: false })
      .limit(limit),
  ) as { ended_at: string; scholar_score_after: number | null }[];
  return rows
    .filter((r) => r.scholar_score_after !== null)
    .map((r) => ({ at: r.ended_at, score: Number(r.scholar_score_after) }))
    .reverse();
}

const studentData = {
  getProfile,
  updateProfile,
  getSubjects,
  getTopics,
  getSessionHistory,
  getSessionsOnDate,
  getSession,
  getSessionAnswers,
  getMasteryEvents,
  getScholarProgression,
  startStudySession,
  startAssessment,
  gradeAssessment,
  recordSession,
  getAchievements,
  getLeaderboard,
  getCompetitionOverview,
  startCompetitionRound,
  submitCompetitionRound,
  getRoundLeaderboard,
  getCompetitionHistory,
  getMyOpportunities,
  getFriends,
  sendFriendRequest,
  respondFriendRequest,
  removeFriend,
  getChallenges,
  createChallenge,
  respondChallenge,
  finishChallenge,
};

export type StudentData = typeof studentData;

/** Returns the (stable) data-access object. */
export function useStudentData(): StudentData {
  return studentData;
}
