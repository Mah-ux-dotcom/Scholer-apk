import type { SessionResult, StudySession } from './types';

export const FOCUS_WEIGHT = 0.3;
export const MASTERY_WEIGHT = 0.7;

export function calculateFocusScore(
  actualDurationSec: number,
  plannedDurationSec: number,
  prematureExits: number,
  interactionCount: number,
): number {
  const completionRatio = Math.min(actualDurationSec / plannedDurationSec, 1);
  const exitPenalty = Math.min(prematureExits * 3, 10);
  const interactionBonus = Math.min(interactionCount * 0.5, 5);
  const raw = completionRatio * 30 - exitPenalty + interactionBonus;
  return Math.max(0, Math.min(30, Math.round(raw * 10) / 10));
}

export function calculateMasteryScore(
  correct: number,
  total: number,
  difficulties: number[],
  timeSpentSec: number[],
): number {
  if (total === 0) return 0;
  const accuracy = correct / total;
  const avgDifficulty =
    difficulties.reduce((a, b) => a + b, 0) / difficulties.length;
  const difficultyBonus = ((avgDifficulty - 1) / 4) * 10;
  const avgTime = timeSpentSec.reduce((a, b) => a + b, 0) / timeSpentSec.length;
  const timePenalty = avgTime > 60 ? Math.min((avgTime - 60) / 10, 5) : 0;
  const raw = accuracy * 70 + difficultyBonus - timePenalty;
  return Math.max(0, Math.min(70, Math.round(raw * 10) / 10));
}

export function calculateSessionScore(focus: number, mastery: number): number {
  return Math.round((focus + mastery) * 10) / 10;
}

export function getRetentionLabel(accuracy: number): string {
  if (accuracy >= 0.9) return 'Strong';
  if (accuracy >= 0.75) return 'Moderate';
  if (accuracy >= 0.6) return 'Developing';
  return 'Needs Review';
}

export function calculateScholarScore(
  sessions: StudySession[],
  currentScore: number,
): number {
  if (sessions.length === 0) return currentScore;
  const recent = sessions.slice(0, 50);
  const avgSession = recent.reduce((sum, s) => sum + s.session_score, 0) / recent.length;
  const weighted = avgSession * 0.4 + currentScore * 0.6;
  return Math.round(weighted * 10) / 10;
}

export function buildSessionResult(
  focusComponent: number,
  masteryComponent: number,
  correct: number,
  total: number,
  difficulties: number[],
  timeSpentSec: number[],
  currentScholarScore: number,
  currentRank: number,
  sessionHistory: StudySession[],
): SessionResult {
  const sessionScore = calculateSessionScore(focusComponent, masteryComponent);
  const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;
  const retentionLabel = getRetentionLabel(correct / total);

  const allSessions = [
    {
      ...({} as StudySession),
      session_score: sessionScore,
    },
    ...sessionHistory,
  ];
  const newScholarScore = calculateScholarScore(allSessions, currentScholarScore);

  const scoreDelta = newScholarScore - currentScholarScore;
  const rankDelta = scoreDelta > 0 ? -Math.round(scoreDelta * 180) : 0;
  const newRank = Math.max(1, currentRank + rankDelta);

  return {
    focusComponent,
    masteryComponent,
    sessionScore,
    accuracy,
    correct,
    total,
    retentionLabel,
    oldScholarScore: currentScholarScore,
    newScholarScore,
    oldRank: currentRank,
    newRank,
  };
}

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
    description: 'Set your own duration',
    studyMin: 30,
    breakMin: 5,
    color: '#10b981',
  },
];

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

export function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
