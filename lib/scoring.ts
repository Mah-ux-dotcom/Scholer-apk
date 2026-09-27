/**
 * SCHOLAR scoring (Phase 1).
 *
 * All formulas are deterministic, pure functions. Since Phase 2 the database
 * is authoritative: public.scholar_focus_score, public.scholar_refresh_stats
 * and public.record_study_session (supabase/migrations/*_phase2_auth_security.sql)
 * implement the same formulas and compute every stored score. The client uses
 * these functions only for display helpers; tests/db/security.test.mjs checks
 * that SQL and TypeScript agree. Change both together.
 *
 * ── SESSION SCORE (0–100) ───────────────────────────────────────────────────
 *   Session Score = Focus (0–30) + Mastery (0–70)          → the 30 / 70 split
 *
 * ── FOCUS (0–30) ────────────────────────────────────────────────────────────
 *   completion  = min(actualStudySec / plannedStudySec, 1)
 *   base        = 25 × completion
 *   engagement  = 5 × min(checkIns / expectedCheckIns, 1) × completion
 *                 expectedCheckIns = max(1, floor(plannedStudySec / 300))
 *                 (the session screen accepts at most one check-in per 5 min)
 *   exitPenalty = min(2 × exitAttempts, 8)
 *   pausePenalty= min(max(pausedSec / plannedStudySec − 0.25, 0) × 10, 5)
 *                 (pausing up to 25% of the planned time is free)
 *   Focus       = clamp(base + engagement − exitPenalty − pausePenalty, 0, 30)
 *   Uses the ACTUAL recorded study time (pauses and breaks excluded).
 *
 * ── MASTERY (0–70) ──────────────────────────────────────────────────────────
 *   masteryPct = Σ(difficulty of correct answers) / Σ(difficulty of all) × 100
 *   Mastery    = 70 × masteryPct / 100
 *   Harder questions count more; plain accuracy is recorded separately.
 *
 * ── SCHOLAR SCORE (0–100) ───────────────────────────────────────────────────
 *   Performance = recency-weighted mean of the Session Scores of the student's
 *   most recent SCHOLAR_WINDOW (20) valid sessions, newest weighted most:
 *     weight_i    = RECENCY_DECAY^i   (i = 0 for the newest session, decay 0.85)
 *     Performance = Σ weight_i × sessionScore_i / Σ weight_i
 *   Evidence    = min(1, n / EVIDENCE_SESSIONS)   (n = valid sessions in the
 *                 window, EVIDENCE_SESSIONS = 5)
 *   Scholar     = Performance × Evidence
 *
 *   Why (Phase 3): Scholar Score now ranks students against each other. One
 *   unusually good session must not rank equal to a sustained record, so a
 *   score needs five assessed sessions to count in full; each session adds
 *   20% until then. This is not a permanent penalty: from the fifth session
 *   on, Scholar = Performance, which still keeps the 30/70 Focus/Mastery
 *   session philosophy. Nothing else (purchases, Pro, social activity, idle
 *   time) enters the score.
 *
 *   It is always recomputed from the session history, never accumulated
 *   incrementally, so a session can never be counted twice. The profile's
 *   Focus Score and Mastery Score are the same recency-weighted means of the
 *   components (so Performance = Focus Score + Mastery Score).
 *   A valid session is one with completed = true (planned time finished, or
 *   PROVE IT passed).
 *
 * ── STREAK ─────────────────────────────────────────────────────────────────
 *   Counted in the student's local calendar days. A day counts when at least
 *   one valid session is completed. Studying again on the same day does not
 *   add to the streak; a missed day resets it.
 */

export const FOCUS_MAX = 30;
export const MASTERY_MAX = 70;
export const SESSION_MAX = FOCUS_MAX + MASTERY_MAX;

export const CHECK_IN_INTERVAL_SEC = 5 * 60;
export const PROVE_IT_PASS_PCT = 60;

export const SCHOLAR_WINDOW = 20;
export const RECENCY_DECAY = 0.85;
export const EVIDENCE_SESSIONS = 5;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

// ── Focus ───────────────────────────────────────────────────────────────────

export interface FocusInput {
  plannedStudySec: number;
  actualStudySec: number;
  pausedSec: number;
  exitAttempts: number;
  checkIns: number;
}

export function expectedCheckIns(plannedStudySec: number): number {
  return Math.max(1, Math.floor(plannedStudySec / CHECK_IN_INTERVAL_SEC));
}

export function calculateFocusScore(input: FocusInput): number {
  const planned = Math.max(1, input.plannedStudySec);
  const completion = clamp(input.actualStudySec / planned, 0, 1);
  const base = 25 * completion;
  const engagement =
    5 * clamp(input.checkIns / expectedCheckIns(planned), 0, 1) * completion;
  const exitPenalty = Math.min(2 * Math.max(0, input.exitAttempts), 8);
  const pausePenalty = Math.min(Math.max(input.pausedSec / planned - 0.25, 0) * 10, 5);
  return round1(clamp(base + engagement - exitPenalty - pausePenalty, 0, FOCUS_MAX));
}

// ── Mastery ─────────────────────────────────────────────────────────────────

export function calculateMasteryPct(
  answers: readonly { isCorrect: boolean; difficulty: number }[],
): number {
  const totalWeight = answers.reduce((sum, a) => sum + Math.max(1, a.difficulty), 0);
  if (totalWeight === 0) return 0;
  const earned = answers.reduce(
    (sum, a) => sum + (a.isCorrect ? Math.max(1, a.difficulty) : 0),
    0,
  );
  return round1((earned / totalWeight) * 100);
}

export function calculateMasteryScore(masteryPct: number): number {
  return round1((clamp(masteryPct, 0, 100) / 100) * MASTERY_MAX);
}

export function calculateSessionScore(focus: number, mastery: number): number {
  return round1(clamp(focus, 0, FOCUS_MAX) + clamp(mastery, 0, MASTERY_MAX));
}

export function getRetentionLabel(accuracyPct: number): string {
  if (accuracyPct >= 90) return 'Strong';
  if (accuracyPct >= 75) return 'Moderate';
  if (accuracyPct >= 60) return 'Developing';
  return 'Needs Review';
}

export function passesProveIt(accuracyPct: number): boolean {
  return accuracyPct >= PROVE_IT_PASS_PCT;
}

// ── Scholar Score & profile scores ──────────────────────────────────────────

/** Mean of `values` (newest first) with weights RECENCY_DECAY^i. */
export function recencyWeightedMean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let weighted = 0;
  let weights = 0;
  values.forEach((value, i) => {
    const w = Math.pow(RECENCY_DECAY, i);
    weighted += w * value;
    weights += w;
  });
  return weighted / weights;
}

export interface ScoredSession {
  session_score: number;
  focus_component: number;
  mastery_component: number;
  mastery_pct: number;
}

export interface PerformanceSummary {
  scholarScore: number;
  /** Recency-weighted Session Score before the evidence factor. */
  performanceScore: number;
  /** Valid sessions counted as evidence (capped at EVIDENCE_SESSIONS). */
  evidenceSessions: number;
  focusScore: number;
  masteryScore: number;
  avgMasteryPct: number;
}

/**
 * Profile performance from valid sessions, newest first. Only the most recent
 * SCHOLAR_WINDOW sessions are considered.
 */
export function calculatePerformanceSummary(
  validSessionsNewestFirst: readonly ScoredSession[],
): PerformanceSummary {
  const recent = validSessionsNewestFirst.slice(0, SCHOLAR_WINDOW);
  const focusScore = round1(recencyWeightedMean(recent.map((s) => Number(s.focus_component))));
  const masteryScore = round1(recencyWeightedMean(recent.map((s) => Number(s.mastery_component))));
  return {
    scholarScore: calculateScholarScore(recent),
    performanceScore: round1(recencyWeightedMean(recent.map((s) => Number(s.session_score)))),
    evidenceSessions: Math.min(recent.length, EVIDENCE_SESSIONS),
    focusScore,
    masteryScore,
    avgMasteryPct: round1(recencyWeightedMean(recent.map((s) => Number(s.mastery_pct)))),
  };
}

/** Share of the score counted given how many valid sessions exist (0–1). */
export function evidenceFactor(validSessions: number): number {
  return Math.min(1, Math.max(0, validSessions) / EVIDENCE_SESSIONS);
}

export function calculateScholarScore(validSessionsNewestFirst: readonly ScoredSession[]): number {
  const recent = validSessionsNewestFirst.slice(0, SCHOLAR_WINDOW);
  const performance = recencyWeightedMean(recent.map((s) => Number(s.session_score)));
  return round1(performance * evidenceFactor(recent.length));
}

// ── Local calendar dates & streak ───────────────────────────────────────────

/** 'YYYY-MM-DD' in the device's local time zone. */
export function localDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Whole calendar days from dateKey `a` to dateKey `b` (b − a). */
export function daysBetween(a: string, b: string): number {
  const toUtc = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

/** Streak after completing a valid session on `today`. */
export function nextStreak(
  previousStreak: number,
  lastStudyDate: string | null,
  today: string,
): number {
  if (!lastStudyDate) return 1;
  const gap = daysBetween(lastStudyDate, today);
  if (gap <= 0) return Math.max(1, previousStreak); // same day: no double counting
  if (gap === 1) return previousStreak + 1;
  return 1;
}

/** The streak to display today: broken chains read as 0. */
export function currentStreak(
  storedStreak: number,
  lastStudyDate: string | null,
  today: string,
): number {
  if (!lastStudyDate) return 0;
  const gap = daysBetween(lastStudyDate, today);
  return gap <= 1 ? storedStreak : 0;
}

// ── Subject / topic mastery ─────────────────────────────────────────────────

export interface MasteryEvent {
  subject_id: string;
  subject_name: string;
  topic_name: string | null;
  mastery_pct: number;
  recorded_at: string | null;
}

export type MasteryTrend = 'up' | 'down' | 'flat' | 'new';

export interface TopicMastery {
  topicName: string;
  masteryPct: number;
  assessments: number;
}

export interface SubjectMastery {
  subjectId: string;
  subjectName: string;
  masteryPct: number;
  assessments: number;
  trend: MasteryTrend;
  topics: TopicMastery[];
}

const TREND_THRESHOLD = 3;
const MASTERY_WINDOW = 10;

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length;
}

/** Recent trend from mastery values (newest first): latest ≤3 vs the same number before them. */
export function masteryTrend(valuesNewestFirst: readonly number[]): MasteryTrend {
  if (valuesNewestFirst.length < 2) return 'new';
  const window = Math.min(3, Math.floor(valuesNewestFirst.length / 2));
  const latest = mean(valuesNewestFirst.slice(0, window));
  const previous = mean(valuesNewestFirst.slice(window, window * 2));
  if (latest - previous >= TREND_THRESHOLD) return 'up';
  if (previous - latest >= TREND_THRESHOLD) return 'down';
  return 'flat';
}

/** Subject and topic mastery from mastery events (any order). */
export function summarizeMastery(events: readonly MasteryEvent[]): SubjectMastery[] {
  const sorted = [...events].sort((a, b) =>
    (b.recorded_at ?? '').localeCompare(a.recorded_at ?? ''),
  );
  const bySubject = new Map<string, MasteryEvent[]>();
  for (const e of sorted) {
    const list = bySubject.get(e.subject_id) ?? [];
    list.push(e);
    bySubject.set(e.subject_id, list);
  }

  const subjects: SubjectMastery[] = [];
  for (const [subjectId, list] of bySubject) {
    const values = list.map((e) => Number(e.mastery_pct));
    const byTopic = new Map<string, number[]>();
    for (const e of list) {
      if (!e.topic_name) continue;
      const topicValues = byTopic.get(e.topic_name) ?? [];
      topicValues.push(Number(e.mastery_pct));
      byTopic.set(e.topic_name, topicValues);
    }
    subjects.push({
      subjectId,
      subjectName: list[0].subject_name,
      masteryPct: round1(recencyWeightedMean(values.slice(0, MASTERY_WINDOW))),
      assessments: list.length,
      trend: masteryTrend(values),
      topics: [...byTopic.entries()]
        .map(([topicName, topicValues]) => ({
          topicName,
          masteryPct: round1(recencyWeightedMean(topicValues.slice(0, MASTERY_WINDOW))),
          assessments: topicValues.length,
        }))
        .sort((a, b) => a.masteryPct - b.masteryPct),
    });
  }
  return subjects.sort((a, b) => b.masteryPct - a.masteryPct);
}

/** Deterministic study recommendation: the weakest assessed subject/topic. */
export function recommendFocusArea(
  subjects: readonly SubjectMastery[],
): { subjectName: string; topicName: string | null; masteryPct: number } | null {
  if (subjects.length === 0) return null;
  const weakest = [...subjects].sort((a, b) => a.masteryPct - b.masteryPct)[0];
  const weakestTopic = weakest.topics[0] ?? null;
  return {
    subjectName: weakest.subjectName,
    topicName: weakestTopic?.topicName ?? null,
    masteryPct: weakestTopic?.masteryPct ?? weakest.masteryPct,
  };
}

// ── Study modes ─────────────────────────────────────────────────────────────

export const STUDY_MODES = [
  {
    id: 'pomodoro' as const,
    label: 'Pomodoro',
    description: '25 min study / 5 min break',
    studyMin: 25,
    breakMin: 5,
    color: '#3b82f6',
  },
  {
    id: 'deep_focus' as const,
    label: 'Deep Focus',
    description: '50 min study / 10 min break',
    studyMin: 50,
    breakMin: 10,
    color: '#06b6d4',
  },
  {
    id: 'exam_sprint' as const,
    label: 'Exam Sprint',
    description: '90 min continuous study',
    studyMin: 90,
    breakMin: 0,
    color: '#f59e0b',
  },
  {
    id: 'custom' as const,
    label: 'Custom',
    description: 'Choose your own duration',
    studyMin: 30,
    breakMin: 0,
    color: '#10b981',
  },
];

export const CUSTOM_DURATION_OPTIONS = [10, 15, 20, 30, 45, 60, 90, 120];
export const MIN_STUDY_MIN = 1;
export const MAX_STUDY_MIN = 180;

export function getStudyModeLabel(mode: string): string {
  return STUDY_MODES.find((m) => m.id === mode)?.label ?? mode;
}

// ── Formatting ──────────────────────────────────────────────────────────────

export function getStageLabel(stage: string): string {
  const labels: Record<string, string> = {
    primary: 'Primary School',
    junior: 'Junior Secondary',
    high_school: 'High School / Pre-University',
    university: 'Undergraduate',
    masters: "Master's",
    doctoral: 'Doctoral / PhD',
  };
  return labels[stage] || stage;
}

export function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

/** Compact study time: '45s', '25m', '1h 42m'. */
export function formatStudyTime(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  if (total < 60) return `${total}s`;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** Decimal hours for totals: 1500 s → '0.42h'. */
export function formatHours(sec: number): string {
  return `${(Math.max(0, sec) / 3600).toFixed(2)}h`;
}

export function formatTimer(sec: number): string {
  const total = Math.max(0, Math.ceil(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
