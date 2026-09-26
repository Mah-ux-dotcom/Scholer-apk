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

export interface StudySession {
  id: string;
  subject_id: string;
  topic_id: string | null;
  subject_name: string;
  topic_name: string | null;
  study_mode: string;
  planned_duration_min: number;
  actual_duration_sec: number;
  focus_score: number;
  mastery_score: number;
  session_score: number;
  assessment_accuracy: number;
  assessment_total: number;
  assessment_correct: number;
  focus_component: number;
  mastery_component: number;
  retention_label: string;
  completed: boolean;
  started_at: string;
  completed_at: string | null;
}

export interface AssessmentAnswer {
  id: string;
  session_id: string;
  question_text: string;
  options: string[];
  correct_index: number;
  chosen_index: number | null;
  difficulty: number;
  is_correct: boolean;
  time_spent_sec: number;
}

export interface MasteryRecord {
  id: string;
  subject_id: string;
  subject_name: string;
  mastery_pct: number;
  total_sessions: number;
  total_study_time_sec: number;
  avg_accuracy: number;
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

export interface StudentProfile {
  name: string;
  country: string;
  countryCode: string;
  educationalStage: string;
  scholarScore: number;
  focusScore: number;
  masteryScore: number;
  streak: number;
  totalSessions: number;
  totalStudyHours: number;
  avgMastery: number;
  globalRank: number;
  isPro: boolean;
  nextGoalScore: number;
  targetOpportunity: string;
  targetRequiredScore: number;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  difficulty: number;
  explanation: string;
}

export interface SessionResult {
  focusComponent: number;
  masteryComponent: number;
  sessionScore: number;
  accuracy: number;
  correct: number;
  total: number;
  retentionLabel: string;
  oldScholarScore: number;
  newScholarScore: number;
  oldRank: number;
  newRank: number;
}
