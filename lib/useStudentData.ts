import { supabase } from './supabase';
import type {
  Subject,
  Topic,
  StudySession,
  AssessmentAnswer,
  MasteryRecord,
  Achievement,
  LeaderboardEntry,
  Opportunity,
  Friend,
  Challenge,
  Competition,
  CompetitionResult,
  StudentProfile,
  SessionEndReason,
} from './types';
import type { GradedAssessment } from './assessment';
import { sessionMetrics, type SessionDraft } from './activeSession';
import {
  SCHOLAR_WINDOW,
  calculateFocusScore,
  calculateMasteryScore,
  calculatePerformanceSummary,
  calculateSessionScore,
  currentStreak,
  getRetentionLabel,
  localDateKey,
  nextStreak,
  type ScoredSession,
} from './scoring';

/**
 * SCHOLAR data access.
 *
 * Every function lives at module scope, so `useStudentData()` returns the
 * same object on every render and can safely be used in hook dependencies.
 * Supabase errors are thrown as DataError instead of being swallowed.
 */

export class DataError extends Error {
  constructor(action: string, cause?: { message?: string } | null) {
    super(cause?.message ? `${action}: ${cause.message}` : action);
    this.name = 'DataError';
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
// Incremented whenever the student's data is written, so screens know when
// cached data is stale (see useAsyncData).

let dataVersion = 0;

export function getDataVersion(): number {
  return dataVersion;
}

function markDataChanged(): void {
  dataVersion += 1;
}

// ── Profile ─────────────────────────────────────────────────────────────────

const ENGINE_VERSION = 1;

async function getProfile(): Promise<StudentProfile> {
  const rows = unwrap(
    'Could not load your profile',
    await supabase.from('app_settings').select('key, value'),
  ) as { key: string; value: string }[];
  const map: Record<string, string> = {};
  rows.forEach((row) => {
    map[row.key] = row.value;
  });
  const lastStudyDate = map['last_study_date'] || null;
  const storedStreak = parseInt(map['streak'] || '0', 10) || 0;
  return {
    name: map['student_name'] || 'Student',
    country: map['country'] || '',
    countryCode: map['country_code'] || '',
    educationalStage: map['educational_stage'] || 'high_school',
    scholarScore: parseFloat(map['scholar_score'] || '0') || 0,
    focusScore: parseFloat(map['focus_score'] || '0') || 0,
    masteryScore: parseFloat(map['mastery_score'] || '0') || 0,
    avgMastery: parseFloat(map['avg_mastery'] || '0') || 0,
    streak: currentStreak(storedStreak, lastStudyDate, localDateKey()),
    lastStudyDate,
    totalSessions: parseInt(map['total_sessions'] || '0', 10) || 0,
    totalStudySeconds: parseInt(map['total_study_seconds'] || '0', 10) || 0,
    isPro: map['is_pro'] === 'true',
    nextGoalScore: parseFloat(map['next_goal_score'] || '90') || 90,
    targetOpportunity: map['target_opportunity'] || '',
    targetRequiredScore: parseFloat(map['target_required_score'] || '0') || 0,
  };
}

/** Updates identity/preference settings. Performance values are derived, not editable. */
async function updateProfile(
  updates: Partial<
    Pick<
      StudentProfile,
      | 'name'
      | 'country'
      | 'countryCode'
      | 'educationalStage'
      | 'isPro'
      | 'nextGoalScore'
      | 'targetOpportunity'
      | 'targetRequiredScore'
    >
  >,
): Promise<void> {
  const keys: Record<string, string | number | boolean | undefined> = {
    student_name: updates.name,
    country: updates.country,
    country_code: updates.countryCode,
    educational_stage: updates.educationalStage,
    is_pro: updates.isPro,
    next_goal_score: updates.nextGoalScore,
    target_opportunity: updates.targetOpportunity,
    target_required_score: updates.targetRequiredScore,
  };
  const rows = Object.entries(keys)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ({ key, value: String(value), updated_at: new Date().toISOString() }));
  if (rows.length === 0) return;
  const { error } = await supabase.from('app_settings').upsert(rows, { onConflict: 'key' });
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

// ── Sessions & mastery ──────────────────────────────────────────────────────

/** Sessions recorded by the Phase 1 engine, newest first (includes ended-early). */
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

/** Valid (completed) sessions, newest first. */
async function getValidSessions(limit: number = SCHOLAR_WINDOW): Promise<StudySession[]> {
  return unwrap(
    'Could not load your study sessions',
    await supabase
      .from('study_sessions')
      .select('*')
      .gte('engine_version', ENGINE_VERSION)
      .eq('completed', true)
      .order('ended_at', { ascending: false })
      .limit(limit),
  ) as StudySession[];
}

/** Valid sessions completed on a local calendar date ('YYYY-MM-DD'). */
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
      .order('created_at'),
  ) as AssessmentAnswer[];
}

/** Per-assessment mastery results (Phase 1 rows only), newest first. */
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

export interface RecordSessionInput {
  draft: SessionDraft;
  graded: GradedAssessment;
  endReason: SessionEndReason;
}

/**
 * Scores and saves a finished session in one transaction
 * (record_study_session): the session, every answer, a mastery record and the
 * refreshed profile summary. Returns the new session id.
 */
async function recordSession({ draft, graded, endReason }: RecordSessionInput): Promise<string> {
  const metrics = sessionMetrics(draft);
  const { config } = draft;
  const completed = endReason !== 'prove_it_failed';

  const focus = calculateFocusScore({
    plannedStudySec: metrics.plannedStudySec,
    actualStudySec: metrics.actualStudySec,
    pausedSec: metrics.pausedSec,
    exitAttempts: draft.exitAttempts,
    checkIns: draft.checkIns,
  });
  const mastery = calculateMasteryScore(graded.masteryPct);
  const sessionScore = calculateSessionScore(focus, mastery);
  const localDate = localDateKey(new Date(metrics.endedAt));

  const [profile, history] = await Promise.all([getProfile(), getValidSessions(SCHOLAR_WINDOW)]);
  const scored: ScoredSession = {
    session_score: sessionScore,
    focus_component: focus,
    mastery_component: mastery,
    mastery_pct: graded.masteryPct,
  };
  const before = calculatePerformanceSummary(history);
  const after = completed ? calculatePerformanceSummary([scored, ...history]) : before;
  const streakAfter = completed
    ? nextStreak(profile.streak, profile.lastStudyDate, localDate)
    : profile.streak;
  const lastStudyDate =
    completed && (!profile.lastStudyDate || profile.lastStudyDate < localDate)
      ? localDate
      : profile.lastStudyDate;

  const session = {
    subject_id: config.subjectId,
    topic_id: config.topicId,
    subject_name: config.subjectName,
    topic_name: config.topicName,
    study_mode: config.mode,
    planned_duration_min: config.plannedStudyMin,
    actual_duration_sec: metrics.actualStudySec,
    paused_duration_sec: metrics.pausedSec,
    break_duration_sec: metrics.breakSec,
    focus_component: focus,
    mastery_component: mastery,
    session_score: sessionScore,
    mastery_pct: graded.masteryPct,
    assessment_accuracy: graded.accuracyPct,
    assessment_total: graded.total,
    assessment_correct: graded.correct,
    retention_label: getRetentionLabel(graded.accuracyPct),
    completed,
    end_reason: endReason,
    exit_attempts: draft.exitAttempts,
    interaction_count: draft.checkIns,
    local_date: localDate,
    scholar_score_before: before.scholarScore,
    scholar_score_after: after.scholarScore,
    streak_after: streakAfter,
    started_at: metrics.startedAt,
    ended_at: metrics.endedAt,
  };

  const answers = graded.answers.map((a) => ({
    question_id: a.questionId,
    question_text: a.questionText,
    options: a.options,
    correct_index: a.correctIndex,
    chosen_index: a.chosenIndex,
    difficulty: a.difficulty,
    is_correct: a.isCorrect,
    time_spent_sec: a.timeSpentSec,
  }));

  const summary = completed
    ? {
        scholar_score: String(after.scholarScore),
        focus_score: String(after.focusScore),
        mastery_score: String(after.masteryScore),
        avg_mastery: String(after.avgMasteryPct),
        streak: String(streakAfter),
        last_study_date: lastStudyDate ?? localDate,
      }
    : {};

  const { data, error } = await supabase.rpc('record_study_session', {
    p_session: session,
    p_answers: answers,
    p_summary: summary,
  });
  if (error) throw new DataError('Could not save your session', error);
  if (typeof data !== 'string') throw new DataError('Could not save your session', { message: 'No session id returned' });
  markDataChanged();
  return data;
}

// ── Demo / social data (unchanged in Phase 1) ───────────────────────────────

async function getAchievements(): Promise<{ all: Achievement[]; earned: string[] }> {
  const [allRes, earnedRes] = await Promise.all([
    supabase.from('achievements').select('*'),
    supabase.from('student_achievements').select('achievement_id'),
  ]);
  const all = unwrap('Could not load achievements', allRes) as Achievement[];
  const earned = (unwrap('Could not load achievements', earnedRes) as { achievement_id: string }[]).map(
    (r) => r.achievement_id,
  );
  return { all, earned };
}

async function getLeaderboard(scope: string): Promise<LeaderboardEntry[]> {
  return unwrap(
    'Could not load the leaderboard',
    await supabase
      .from('leaderboard_entries')
      .select('*')
      .eq('scope', scope)
      .order('scholar_score', { ascending: false }),
  ) as LeaderboardEntry[];
}

async function getOpportunities(): Promise<Opportunity[]> {
  return unwrap(
    'Could not load opportunities',
    await supabase.from('opportunities').select('*').order('deadline', { ascending: true }),
  ) as Opportunity[];
}

async function getFriends(): Promise<Friend[]> {
  return unwrap(
    'Could not load friends',
    await supabase.from('friends').select('*').order('scholar_score', { ascending: false }),
  ) as Friend[];
}

async function getChallenges(): Promise<Challenge[]> {
  return unwrap(
    'Could not load challenges',
    await supabase.from('challenges').select('*').order('created_at', { ascending: false }),
  ) as Challenge[];
}

async function getCompetitions(): Promise<Competition[]> {
  return unwrap(
    'Could not load competitions',
    await supabase.from('competitions').select('*').order('created_at', { ascending: false }),
  ) as Competition[];
}

async function getCompetitionResults(): Promise<CompetitionResult[]> {
  return unwrap(
    'Could not load competition results',
    await supabase
      .from('competition_results')
      .select('*, competition:competitions(*)')
      .eq('is_current_student', true),
  ) as CompetitionResult[];
}

const studentData = {
  getProfile,
  updateProfile,
  getSubjects,
  getTopics,
  getSessionHistory,
  getValidSessions,
  getSessionsOnDate,
  getSession,
  getSessionAnswers,
  getMasteryEvents,
  recordSession,
  getAchievements,
  getLeaderboard,
  getOpportunities,
  getFriends,
  getChallenges,
  getCompetitions,
  getCompetitionResults,
};

export type StudentData = typeof studentData;

/** Returns the (stable) data-access object. */
export function useStudentData(): StudentData {
  return studentData;
}
