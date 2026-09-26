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

export interface LeaderboardEntry {
  id: string;
  student_name: string;
  country: string | null;
  country_code: string | null;
  scholar_score: number;
  focus_score: number;
  mastery_score: number;
  sessions: number;
  streak: number;
  scope: string;
  is_current_student: boolean;
}

export interface Opportunity {
  id: string;
  title: string;
  provider: string;
  provider_type: string;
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
  application_url: string | null;
  application_instructions: string | null;
  is_demo: boolean;
  logo_color: string;
}

export interface Friend {
  id: string;
  name: string;
  country: string | null;
  country_code: string | null;
  scholar_score: number;
  streak: number;
  sessions: number;
  status: string;
}

export interface Challenge {
  id: string;
  friend_name: string;
  subject_name: string | null;
  target_score: number;
  my_score: number;
  friend_score: number;
  status: string;
  deadline: string | null;
  winner: string | null;
}

export interface Competition {
  id: string;
  name: string;
  season: string;
  description: string | null;
  total_participants: number;
  qualification_pool: number;
  status: string;
  is_demo: boolean;
}

export interface CompetitionResult {
  id: string;
  competition_id: string;
  student_name: string;
  rank: number;
  scholar_score: number;
  qualified: boolean;
  is_current_student: boolean;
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
