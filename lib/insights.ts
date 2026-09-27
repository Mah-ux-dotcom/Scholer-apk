/**
 * SCHOLAR Pro — Study Insights (pure, deterministic).
 *
 * Computed on the device from the student's own study sessions and mastery
 * records, which the student can already read. Insights are read-only views:
 * nothing here writes data, and nothing feeds the Scholar Score, leaderboards,
 * qualification, round grading or achievements (all server-computed).
 * The study plan is rule-based, not AI.
 */
import { round1, summarizeMastery, type MasteryEvent } from './scoring';

export interface InsightSession {
  subject_id: string;
  subject_name: string;
  started_at: string;
  ended_at: string | null;
  planned_duration_min: number;
  actual_duration_sec: number;
  paused_duration_sec: number;
  exit_attempts: number;
  completed: boolean;
  session_score: number;
  focus_component: number;
  mastery_component: number;
  mastery_pct: number;
  local_date: string | null;
}

export interface WeekBucket {
  /** Monday of the week, YYYY-MM-DD. */
  weekStart: string;
  minutes: number;
  sessions: number;
}

export interface FocusBreakdown {
  sessions: number;
  avgCompletionPct: number;
  avgPauseMin: number;
  avgExitAttempts: number;
  avgFocusComponent: number; // of 30
  avgMasteryComponent: number; // of 70
}

export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night';

export interface DayPartStat {
  part: DayPart;
  sessions: number;
  avgSessionScore: number;
}

export interface SubjectTrend {
  subjectId: string;
  subjectName: string;
  sessions: number;
  earlierAvgMastery: number | null;
  recentAvgMastery: number;
  change: number | null;
}

export interface PlanItem {
  subjectName: string;
  topicName: string;
  masteryPct: number;
  assessments: number;
  action: string;
}

export interface StudyInsights {
  weekly: WeekBucket[];
  focus: FocusBreakdown | null;
  dayParts: DayPartStat[];
  bestDayPart: DayPart | null;
  subjects: SubjectTrend[];
  plan: PlanItem[];
}

const WEEKS = 8;
const MIN_SESSIONS_FOR_DAYPART = 2;
const PLAN_SIZE = 3;

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Monday (local time) of the week containing `d`. */
export function weekStartOf(d: Date): string {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const offset = (copy.getDay() + 6) % 7; // Mon=0 … Sun=6
  copy.setDate(copy.getDate() - offset);
  return isoDate(copy);
}

function sessionDate(s: InsightSession): Date {
  if (s.local_date) {
    const [y, m, d] = s.local_date.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(s.ended_at ?? s.started_at);
}

export function dayPartOf(hour: number): DayPart {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'night';
}

export function planAction(masteryPct: number): string {
  if (masteryPct < 50) return 'Re-read the notes, then take Prove It again';
  if (masteryPct < 75) return 'Practice with Active Recall, then Prove It';
  return 'Short spaced review to keep it fresh';
}

export function computeStudyInsights(
  sessions: readonly InsightSession[],
  masteryEvents: readonly MasteryEvent[],
  now: Date = new Date(),
): StudyInsights {
  // Weekly study time (all recorded time, completed or not), last 8 weeks.
  const weekly: WeekBucket[] = [];
  const thisWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (let i = WEEKS - 1; i >= 0; i--) {
    const d = new Date(thisWeek);
    d.setDate(d.getDate() - i * 7);
    weekly.push({ weekStart: weekStartOf(d), minutes: 0, sessions: 0 });
  }
  const byWeek = new Map(weekly.map((w) => [w.weekStart, w]));
  for (const s of sessions) {
    const bucket = byWeek.get(weekStartOf(sessionDate(s)));
    if (!bucket) continue;
    bucket.minutes += Math.max(0, Number(s.actual_duration_sec)) / 60;
    bucket.sessions += 1;
  }
  for (const w of weekly) w.minutes = Math.round(w.minutes);

  const completed = sessions.filter((s) => s.completed);

  const focus: FocusBreakdown | null = completed.length
    ? {
        sessions: completed.length,
        avgCompletionPct: round1(
          avg(
            completed.map((s) =>
              s.planned_duration_min > 0
                ? Math.min(100, (Number(s.actual_duration_sec) / (s.planned_duration_min * 60)) * 100)
                : 0,
            ),
          ),
        ),
        avgPauseMin: round1(avg(completed.map((s) => Number(s.paused_duration_sec) / 60))),
        avgExitAttempts: round1(avg(completed.map((s) => Number(s.exit_attempts)))),
        avgFocusComponent: round1(avg(completed.map((s) => Number(s.focus_component)))),
        avgMasteryComponent: round1(avg(completed.map((s) => Number(s.mastery_component)))),
      }
    : null;

  // Time of day (device local time) vs. session score.
  const parts: DayPart[] = ['morning', 'afternoon', 'evening', 'night'];
  const dayParts: DayPartStat[] = parts.map((part) => {
    const scores = completed
      .filter((s) => dayPartOf(new Date(s.started_at).getHours()) === part)
      .map((s) => Number(s.session_score));
    return { part, sessions: scores.length, avgSessionScore: round1(avg(scores)) };
  });
  const eligible = dayParts.filter((p) => p.sessions >= MIN_SESSIONS_FOR_DAYPART);
  const bestDayPart = eligible.length
    ? eligible.reduce((best, p) => (p.avgSessionScore > best.avgSessionScore ? p : best)).part
    : null;

  // Per-subject mastery trend: earlier half vs recent half of completed sessions.
  const bySubject = new Map<string, InsightSession[]>();
  for (const s of completed) {
    const list = bySubject.get(s.subject_id) ?? [];
    list.push(s);
    bySubject.set(s.subject_id, list);
  }
  const subjects: SubjectTrend[] = [...bySubject.entries()]
    .map(([subjectId, list]) => {
      const ordered = [...list].sort((a, b) => a.started_at.localeCompare(b.started_at));
      const values = ordered.map((s) => Number(s.mastery_pct));
      const half = Math.floor(values.length / 2);
      const earlier = half >= 1 ? round1(avg(values.slice(0, half))) : null;
      const recent = round1(avg(half >= 1 ? values.slice(half) : values));
      return {
        subjectId,
        subjectName: ordered[ordered.length - 1].subject_name,
        sessions: values.length,
        earlierAvgMastery: earlier,
        recentAvgMastery: recent,
        change: earlier === null ? null : round1(recent - earlier),
      };
    })
    .sort((a, b) => b.sessions - a.sessions || a.subjectName.localeCompare(b.subjectName));

  // Rule-based plan: the weakest assessed topics first.
  const plan: PlanItem[] = summarizeMastery(masteryEvents)
    .flatMap((subj) =>
      subj.topics.map((t) => ({
        subjectName: subj.subjectName,
        topicName: t.topicName,
        masteryPct: t.masteryPct,
        assessments: t.assessments,
        action: planAction(t.masteryPct),
      })),
    )
    .sort(
      (a, b) =>
        a.masteryPct - b.masteryPct ||
        a.assessments - b.assessments ||
        a.subjectName.localeCompare(b.subjectName) ||
        a.topicName.localeCompare(b.topicName),
    )
    .slice(0, PLAN_SIZE);

  return { weekly, focus, dayParts, bestDayPart, subjects, plan };
}
