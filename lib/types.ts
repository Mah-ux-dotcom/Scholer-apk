export type StudyMode = 'pomodoro' | 'deep_focus' | 'exam_sprint' | 'custom';

export interface Subject {
  id: string;
  name: string;
  icon: string;
  color: string;
  sort_order: number;
}

export interface Topic {
  id: string;
  subject_id: string;
  name: string;
  description: string | null;
  difficulty: number;
}

/**
 * How a study session ended.
 * - completed:        the planned study time ran out and the assessment was taken.
 * - prove_it_passed:  the student left early via PROVE IT and passed the assessment.
 * - prove_it_failed:  the student left early via PROVE IT, did not pass, and chose to end.
 */
export type SessionEndReason = 'completed' | 'prove_it_passed' | 'prove_it_failed';

export interface StudySession {
  id: string;
  subject_id: string;
  topic_id: string | null;
  subject_name: string;
  topic_name: string | null;
  study_mode: string;
  planned_duration_min: number;
  actual_duration_sec: number;
  paused_duration_sec: number;
  break_duration_sec: number;
  focus_score: number;
  mastery_score: number;
  session_score: number;
  mastery_pct: number;
  assessment_accuracy: number;
  assessment_total: number;
  assessment_correct: number;
  focus_component: number;
  mastery_component: number;
  retention_label: string;
  completed: boolean;
  end_reason: SessionEndReason | null;
  exit_attempts: number;
  interaction_count: number;
  local_date: string | null;
  scholar_score_before: number | null;
  scholar_score_after: number | null;
  streak_after: number | null;
  engine_version: number | null;
  started_at: string;
  ended_at: string | null;
  completed_at: string | null;
}

export interface AssessmentAnswer {
  id: string;
  session_id: string;
  question_id: string | null;
  question_text: string;
  /** Options in canonical (question bank) order. */
  options: string[];
  /** Index into `options` (canonical order). */
  correct_index: number;
  /** Index into `options` (canonical order). */
  chosen_index: number | null;
  difficulty: number;
  is_correct: boolean;
  time_spent_sec: number;
  /** Copied from the server question bank when the session is recorded. */
  explanation: string | null;
}

/**
 * One mastery result per assessed session (Phase 1 rows have session_id set;
 * legacy seeded aggregate rows have session_id = null and are ignored).
 */
export interface MasteryRecord {
  id: string;
  subject_id: string;
  subject_name: string;
  topic_id: string | null;
  topic_name: string | null;
  session_id: string | null;
  mastery_pct: number;
  avg_accuracy: number;
  recorded_at: string | null;
}

export interface Achievement {
  id: string;
  name: string;
  description: string | null;
  icon: string;
  tier: string;
  threshold: number;
  metric: string;
}

/**
 * The student's profile. Identity fields come from app_settings; performance
 * fields are the Phase 1 summary written by record_study_session().
 */
export interface StudentProfile {
  name: string;
  country: string;
  countryCode: string;
  educationalStage: string;
  /** 0–100, see calculateScholarScore in lib/scoring.ts */
  scholarScore: number;
  /** 0–30 */
  focusScore: number;
  /** 0–70 */
  masteryScore: number;
  /** 0–100 % */
  avgMastery: number;
  /** Current streak (already reset to 0 if the chain is broken). */
  streak: number;
  lastStudyDate: string | null;
  totalSessions: number;
  totalStudySeconds: number;
  isPro: boolean;
  /** Share this code so friends can send a request. */
  friendCode: string;
  /** Student's choice to appear on public leaderboards. */
  showOnLeaderboards: boolean;
  /** Recency-weighted Session Score before the evidence factor. */
  performanceScore: number;
  /** Valid sessions counted towards the evidence factor (max 5). */
  evidenceSessions: number;
  nextGoalScore: number;
  targetOpportunity: string;
  targetRequiredScore: number;
}

/** A question as stored in the question bank. */
export interface Question {
  id: string;
  subject: string;
  topic: string;
  question: string;
  options: string[];
  /** Index into `options` of the correct answer. */
  correctIndex: number;
  /** 1 (basic) – 4 (advanced) */
  difficulty: number;
  explanation: string;
}

// ── Phase 3: competition, leaderboards, opportunities, social ───────────────

/** A public leaderboard row (no internal ids, no private data). */
export interface LeaderboardRow {
  rank: number;
  display_name: string;
  country: string;
  country_code: string;
  scholar_score: number;
  sessions: number;
  is_me: boolean;
}

export type LeaderboardScope = 'global' | 'national' | 'friends';

export type Phase = 'draft' | 'upcoming' | 'active' | 'ended' | 'finalized' | 'cancelled';

export type SeasonStatusCode =
  | 'upcoming'
  | 'cancelled'
  | 'awaiting_results'
  | 'qualified'
  | 'not_qualified'
  | 'did_not_participate'
  | 'not_eligible'
  | 'building_eligibility'
  | 'below_minimum'
  | 'forming'
  | 'qualifying'
  | 'outside_cutoff';

export interface SeasonStatus {
  status: SeasonStatusCode;
  reason: string | null;
  season_sessions: number;
  season_rank: number | null;
  field_size: number | null;
  cutoff_score: number | null;
  points_to_cutoff: number | null;
}

export interface Season {
  id: string;
  name: string;
  description: string;
  starts_at: string;
  ends_at: string;
  phase: Phase;
  qualification_cutoff_rank: number;
  min_qualifying_score: number;
  min_season_sessions: number;
  is_demo: boolean;
  my: SeasonStatus;
}

export interface RoundEntrySummary {
  status: 'in_progress' | 'submitted' | 'expired';
  score: number | null;
  correct: number | null;
  total: number | null;
  time_taken_sec: number | null;
  final_rank: number | null;
  advanced: boolean | null;
  deadline_at: string;
  provisional_rank: number | null;
}

export interface CompetitionRound {
  id: string;
  name: string;
  description: string;
  stage_order: number;
  entry_rule: 'season_eligible' | 'season_qualified' | 'advanced_from_previous';
  starts_at: string;
  ends_at: string;
  phase: Phase;
  subject: string | null;
  question_count: number;
  time_limit_sec: number;
  advance_top_n: number | null;
  participants: number;
  my_entry: RoundEntrySummary | null;
  can_enter: boolean;
  block_reason: string | null;
}

export interface Standing {
  ranked: boolean;
  not_ranked_reason: string | null;
  scholar_score: number;
  performance_score: number;
  evidence_sessions: number;
  evidence_required: number;
  global_rank: number | null;
  global_field: number;
  national_rank: number | null;
  national_field: number | null;
  country_code: string;
}

export interface CompetitionOverview {
  standing: Standing;
  season: Season | null;
  rounds: CompetitionRound[];
}

export interface RoundQuestion {
  id: string;
  topic: string;
  question: string;
  options: string[];
  difficulty: number;
}

export interface StartedRound {
  entry_id: string;
  round_id: string;
  round_name: string;
  deadline_at: string;
  resumed: boolean;
  questions: RoundQuestion[];
}

export interface RoundSubmission {
  status: 'submitted' | 'expired';
  score?: number;
  correct?: number;
  total?: number;
  time_taken_sec?: number;
  provisional_rank?: number;
  participants?: number;
}

export interface RoundLeaderboardRow {
  rank: number;
  display_name: string;
  country_code: string;
  score: number;
  time_taken_sec: number;
  advanced: boolean | null;
  is_me: boolean;
}

export interface CompetitionHistory {
  entries: {
    season_name: string;
    round_name: string;
    stage_order: number;
    status: string;
    score: number | null;
    correct: number | null;
    total: number | null;
    final_rank: number | null;
    advanced: boolean | null;
    submitted_at: string | null;
    round_phase: Phase;
  }[];
  qualifications: {
    season_name: string;
    status: 'qualified' | 'not_qualified';
    final_rank: number;
    field_size: number;
    final_scholar_score: number;
    decided_at: string;
  }[];
  selections: {
    opportunity_title: string;
    provider: string;
    status: 'selected' | 'awarded' | 'not_selected';
    decided_at: string;
  }[];
}

export type Eligibility = 'eligible' | 'may_be_eligible' | 'not_eligible';

export interface EligibilityCheck {
  criterion: 'stage' | 'country' | 'scholar_score' | 'mastery' | 'subjects' | 'qualification';
  status: 'met' | 'not_met' | 'unknown';
  required: string | number | null;
  actual?: number;
}

/** An open opportunity with the signed-in student's server-computed eligibility. */
export interface OpportunityMatch {
  id: string;
  title: string;
  provider: string;
  provider_type: string;
  is_scholar_funded: boolean;
  opportunity_type: string;
  description: string | null;
  educational_stage: string | null;
  countries: string[] | null;
  subjects: string[] | null;
  min_scholar_score: number;
  min_mastery: number;
  deadline: string | null;
  available_awards: number;
  funding_benefit: string | null;
  funding_type: string | null;
  application_url: string | null;
  application_instructions: string | null;
  is_demo: boolean;
  logo_color: string;
  eligibility: Eligibility;
  checks: EligibilityCheck[];
  selection_status: 'selected' | 'awarded' | 'not_selected' | null;
}

export interface FriendRow {
  friendship_id: string;
  display_name: string;
  country_code: string;
  status: 'pending' | 'accepted';
  direction: 'friends' | 'incoming' | 'outgoing';
  scholar_score: number | null;
  streak: number | null;
}

export type ChallengeMetric = 'sessions' | 'study_minutes' | 'correct_answers';

export interface ChallengeRow {
  id: string;
  title: string;
  metric: ChallengeMetric;
  target: number;
  subject: string | null;
  starts_at: string;
  ends_at: string;
  state: 'active' | 'ended' | 'finished' | 'cancelled';
  is_creator: boolean;
  my_status: 'invited' | 'joined';
  participants: {
    display_name: string;
    status: 'invited' | 'joined';
    is_me: boolean;
    progress: number | null;
    reached: boolean | null;
  }[];
}

