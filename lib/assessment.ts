/**
 * SCHOLAR assessment types (Phase 2: server-authoritative).
 *
 * The server selects questions and shuffles their options
 * (start_assessment), grades the chosen options against its private question
 * bank (grade_assessment) and computes every score when the session is
 * recorded (record_study_session). The client only ever sees questions
 * without answer keys, and submits which displayed option was chosen.
 */

export type AssessmentKind = 'completion' | 'prove_it';

export interface PresentedQuestion {
  id: string;
  topic: string;
  question: string;
  /** Options in display (shuffled) order. */
  options: string[];
  difficulty: number;
}

export interface Assessment {
  attemptId: string;
  kind: AssessmentKind;
  subject: string;
  /** The question-bank topic used, if the session topic could be matched. */
  topic: string | null;
  /** How many of the questions come from the matched topic. */
  topicQuestionCount: number;
  questions: PresentedQuestion[];
}

export interface AssessmentResponse {
  questionId: string;
  /** Index into PresentedQuestion.options (display order). */
  chosenDisplayIndex: number;
  timeSpentSec: number;
}

/** Server grading result. Contains no answer key. */
export interface GradeResult {
  attemptId: string;
  kind: AssessmentKind;
  correct: number;
  total: number;
  accuracyPct: number;
  masteryPct: number;
  /** Accuracy met the PROVE IT threshold. */
  passed: boolean;
}
