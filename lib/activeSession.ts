import type { StudyMode } from './types';
import type { TimerState } from './studyTimer';
import { MAX_STUDY_MIN, MIN_STUDY_MIN, STUDY_MODES } from './scoring';

/** What the student chose on the Study screen. Passed to /session as URL params. */
export interface SessionConfig {
  subjectId: string;
  subjectName: string;
  topicId: string | null;
  topicName: string | null;
  mode: StudyMode;
  plannedStudyMin: number;
  breakMin: number;
  color: string;
}

export function sessionConfigToParams(config: SessionConfig): Record<string, string> {
  return {
    subjectId: config.subjectId,
    subjectName: config.subjectName,
    topicId: config.topicId ?? '',
    topicName: config.topicName ?? '',
    mode: config.mode,
    duration: String(config.plannedStudyMin),
    breakMin: String(config.breakMin),
    color: config.color,
  };
}

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? '' : value ?? '';
}

export function parseSessionConfig(
  params: Record<string, string | string[] | undefined>,
): SessionConfig | null {
  const subjectId = firstParam(params.subjectId);
  const subjectName = firstParam(params.subjectName);
  const mode = firstParam(params.mode) as StudyMode;
  const duration = Number(firstParam(params.duration));
  const breakMin = Number(firstParam(params.breakMin) || '0');
  if (!subjectId || !subjectName) return null;
  if (!STUDY_MODES.some((m) => m.id === mode)) return null;
  if (!Number.isFinite(duration) || duration < MIN_STUDY_MIN || duration > MAX_STUDY_MIN) return null;
  return {
    subjectId,
    subjectName,
    topicId: firstParam(params.topicId) || null,
    topicName: firstParam(params.topicName) || null,
    mode,
    plannedStudyMin: duration,
    breakMin: Number.isFinite(breakMin) && breakMin > 0 ? breakMin : 0,
    color: firstParam(params.color) || '#3b82f6',
  };
}

/**
 * A study session that has stopped (timer finished, or PROVE IT chosen) and
 * is waiting for its assessment. Held in memory between screens.
 */
export interface SessionDraft {
  config: SessionConfig;
  /** Server-side study run (start_study_session); the server's clock is authoritative. */
  runId: string;
  /** 'completed' = planned time finished; 'prove_it' = student left early. */
  exit: 'completed' | 'prove_it';
  /** Final timer state, or a suspended snapshot for PROVE IT (resumable). */
  timer: TimerState;
  exitAttempts: number;
  checkIns: number;
  lastCheckInAt: number | null;
}

export interface SessionMetrics {
  plannedStudySec: number;
  actualStudySec: number;
  pausedSec: number;
  breakSec: number;
  startedAt: string;
  endedAt: string;
}

export function sessionMetrics(draft: SessionDraft): SessionMetrics {
  const { timer } = draft;
  const endedAtMs = timer.endedAt ?? timer.segmentStart;
  return {
    plannedStudySec: Math.round(timer.plannedStudyMs / 1000),
    actualStudySec: Math.round(timer.studyMs / 1000),
    pausedSec: Math.round(timer.pausedMs / 1000),
    breakSec: Math.round(timer.breakMs / 1000),
    startedAt: new Date(timer.startedAt).toISOString(),
    endedAt: new Date(endedAtMs).toISOString(),
  };
}

let pendingSession: SessionDraft | null = null;

export function setPendingSession(draft: SessionDraft): void {
  pendingSession = draft;
}

export function getPendingSession(): SessionDraft | null {
  return pendingSession;
}

export function clearPendingSession(): void {
  pendingSession = null;
}
