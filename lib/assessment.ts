import type { Question } from './types';
import { getSubjectQuestions, resolveSubject, resolveTopic } from './questionBank';
import { calculateMasteryPct } from './scoring';

/**
 * SCHOLAR assessment engine (Phase 1, client-side).
 *
 * createAssessment() selects questions and shuffles their options. The screen
 * only ever receives PresentedQuestion objects, which contain no answer key.
 * The key (question + display→canonical option mapping) lives in a private
 * module registry and is consumed exactly once by gradeAssessment().
 *
 * Phase 2 will move selection and grading to the server; this module's API
 * (create → present → grade) is designed so that swap is local.
 */

export const DEFAULT_QUESTION_COUNT = 5;

export interface PresentedQuestion {
  id: string;
  topic: string;
  question: string;
  /** Options in display (shuffled) order. */
  options: string[];
  difficulty: number;
}

export interface Assessment {
  id: string;
  subject: string;
  /** The canonical bank topic used, if the session topic could be matched. */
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

export interface GradedAnswer {
  questionId: string;
  questionText: string;
  topic: string;
  /** Canonical (bank) option order. */
  options: string[];
  correctIndex: number;
  chosenIndex: number;
  isCorrect: boolean;
  difficulty: number;
  timeSpentSec: number;
  explanation: string;
}

export interface GradedAssessment {
  assessmentId: string;
  subject: string;
  topic: string | null;
  total: number;
  correct: number;
  /** 0–100, unweighted share of correct answers. */
  accuracyPct: number;
  /** 0–100, difficulty-weighted accuracy (see calculateMasteryPct). */
  masteryPct: number;
  answers: GradedAnswer[];
}

export class AssessmentError extends Error {}

interface AnswerKeyEntry {
  question: Question;
  /** displayToCanonical[displayIndex] = canonical option index */
  displayToCanonical: number[];
}

const answerKeys = new Map<string, Map<string, AnswerKeyEntry>>();

type Rng = () => number;

export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

let assessmentCounter = 0;
function newAssessmentId(): string {
  assessmentCounter += 1;
  return `asmt-${Date.now().toString(36)}-${assessmentCounter}`;
}

/**
 * Selects questions for a subject/topic: questions from the matched topic
 * first, then other questions from the same subject to reach `count`.
 * Never falls back to a different subject.
 */
export function selectQuestions(
  subjectName: string,
  topicName: string | null,
  count: number = DEFAULT_QUESTION_COUNT,
  rng: Rng = Math.random,
): { subject: string; topic: string | null; topicQuestionCount: number; questions: Question[] } {
  const subject = resolveSubject(subjectName);
  const pool = getSubjectQuestions(subjectName);
  if (!subject || pool.length === 0) {
    throw new AssessmentError(`No assessment questions are available for ${subjectName} yet.`);
  }
  const topic = resolveTopic(subject, topicName);
  const topicPool = topic ? shuffle(pool.filter((q) => q.topic === topic), rng) : [];
  const otherPool = shuffle(pool.filter((q) => q.topic !== topic), rng);
  const fromTopic = topicPool.slice(0, count);
  const questions = [...fromTopic, ...otherPool.slice(0, count - fromTopic.length)];
  return { subject, topic, topicQuestionCount: fromTopic.length, questions };
}

export function createAssessment(
  subjectName: string,
  topicName: string | null,
  count: number = DEFAULT_QUESTION_COUNT,
  rng: Rng = Math.random,
): Assessment {
  const selection = selectQuestions(subjectName, topicName, count, rng);
  const id = newAssessmentId();
  const key = new Map<string, AnswerKeyEntry>();

  const presented = selection.questions.map((question) => {
    const displayToCanonical = shuffle(
      question.options.map((_, i) => i),
      rng,
    );
    key.set(question.id, { question, displayToCanonical });
    return {
      id: question.id,
      topic: question.topic,
      question: question.question,
      options: displayToCanonical.map((i) => question.options[i]),
      difficulty: question.difficulty,
    };
  });

  answerKeys.set(id, key);
  return {
    id,
    subject: selection.subject,
    topic: selection.topic,
    topicQuestionCount: selection.topicQuestionCount,
    questions: presented,
  };
}

/**
 * Grades a completed assessment. Every question must have exactly one answer.
 * The answer key is discarded after grading, so an assessment can only be
 * graded once.
 */
export function gradeAssessment(
  assessment: Assessment,
  responses: AssessmentResponse[],
): GradedAssessment {
  const key = answerKeys.get(assessment.id);
  if (!key) {
    throw new AssessmentError('This assessment has expired or was already submitted.');
  }

  const byQuestion = new Map(responses.map((r) => [r.questionId, r]));
  const missing = assessment.questions.filter((q) => {
    const r = byQuestion.get(q.id);
    return !r || r.chosenDisplayIndex < 0 || r.chosenDisplayIndex >= q.options.length;
  });
  if (missing.length > 0) {
    throw new AssessmentError(`Answer all questions before submitting (${missing.length} unanswered).`);
  }

  const answers: GradedAnswer[] = assessment.questions.map((presented) => {
    const entry = key.get(presented.id);
    if (!entry) throw new AssessmentError('Assessment answer key is incomplete.');
    const response = byQuestion.get(presented.id)!;
    const chosenIndex = entry.displayToCanonical[response.chosenDisplayIndex];
    const { question } = entry;
    return {
      questionId: question.id,
      questionText: question.question,
      topic: question.topic,
      options: question.options,
      correctIndex: question.correctIndex,
      chosenIndex,
      isCorrect: chosenIndex === question.correctIndex,
      difficulty: question.difficulty,
      timeSpentSec: Math.max(0, Math.round(response.timeSpentSec)),
      explanation: question.explanation,
    };
  });

  answerKeys.delete(assessment.id);

  const correct = answers.filter((a) => a.isCorrect).length;
  const total = answers.length;
  return {
    assessmentId: assessment.id,
    subject: assessment.subject,
    topic: assessment.topic,
    total,
    correct,
    accuracyPct: total > 0 ? Math.round((correct / total) * 1000) / 10 : 0,
    masteryPct: calculateMasteryPct(answers),
    answers,
  };
}
