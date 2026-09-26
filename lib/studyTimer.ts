/**
 * Study-session timer state machine.
 *
 *   STUDYING ⇄ PAUSED
 *   STUDYING ──(planned study time reached)──▶ BREAK ──(break over / skipped)──▶ COMPLETED
 *                                         └──(mode has no break)──────────────▶ COMPLETED
 *
 * Time is derived from wall-clock timestamps rather than counted ticks, so the
 * recorded durations stay correct if ticks are delayed or the app is
 * backgrounded. Every function is pure: (state, now) → state. Returning the
 * same object when nothing changes lets React skip re-renders.
 */

export type TimerPhase = 'studying' | 'paused' | 'break' | 'completed';

export interface TimerState {
  phase: TimerPhase;
  plannedStudyMs: number;
  plannedBreakMs: number;
  /** Study time accumulated in closed segments. */
  studyMs: number;
  /** Paused time accumulated in closed segments. */
  pausedMs: number;
  /** Break time accumulated in closed segments. */
  breakMs: number;
  /** Timestamp at which the current phase segment began. */
  segmentStart: number;
  startedAt: number;
  /** When the planned study time was reached (null if it never was). */
  studyEndedAt: number | null;
  endedAt: number | null;
}

export function createTimer(plannedStudyMs: number, plannedBreakMs: number, now: number): TimerState {
  return {
    phase: 'studying',
    plannedStudyMs: Math.max(1000, plannedStudyMs),
    plannedBreakMs: Math.max(0, plannedBreakMs),
    studyMs: 0,
    pausedMs: 0,
    breakMs: 0,
    segmentStart: now,
    startedAt: now,
    studyEndedAt: null,
    endedAt: null,
  };
}

export function studyElapsedMs(s: TimerState, now: number): number {
  const open = s.phase === 'studying' ? Math.max(0, now - s.segmentStart) : 0;
  return Math.min(s.plannedStudyMs, s.studyMs + open);
}

export function pausedElapsedMs(s: TimerState, now: number): number {
  return s.pausedMs + (s.phase === 'paused' ? Math.max(0, now - s.segmentStart) : 0);
}

export function breakElapsedMs(s: TimerState, now: number): number {
  const open = s.phase === 'break' ? Math.max(0, now - s.segmentStart) : 0;
  return Math.min(s.plannedBreakMs, s.breakMs + open);
}

/** Applies time-based transitions (study → break → completed). */
export function advanceTimer(s: TimerState, now: number): TimerState {
  let next = s;
  if (next.phase === 'studying' && next.studyMs + (now - next.segmentStart) >= next.plannedStudyMs) {
    const studyDoneAt = next.segmentStart + (next.plannedStudyMs - next.studyMs);
    const hasBreak = next.plannedBreakMs > 0;
    next = {
      ...next,
      phase: hasBreak ? 'break' : 'completed',
      studyMs: next.plannedStudyMs,
      studyEndedAt: studyDoneAt,
      segmentStart: studyDoneAt,
      endedAt: hasBreak ? null : studyDoneAt,
    };
  }
  if (next.phase === 'break' && next.breakMs + (now - next.segmentStart) >= next.plannedBreakMs) {
    const breakDoneAt = next.segmentStart + (next.plannedBreakMs - next.breakMs);
    next = {
      ...next,
      phase: 'completed',
      breakMs: next.plannedBreakMs,
      segmentStart: breakDoneAt,
      endedAt: breakDoneAt,
    };
  }
  return next;
}

export function pauseTimer(s: TimerState, now: number): TimerState {
  const current = advanceTimer(s, now);
  if (current.phase !== 'studying') return current;
  return {
    ...current,
    phase: 'paused',
    studyMs: current.studyMs + (now - current.segmentStart),
    segmentStart: now,
  };
}

export function resumeTimer(s: TimerState, now: number): TimerState {
  if (s.phase !== 'paused') return s;
  return {
    ...s,
    phase: 'studying',
    pausedMs: s.pausedMs + (now - s.segmentStart),
    segmentStart: now,
  };
}

export function skipBreak(s: TimerState, now: number): TimerState {
  const current = advanceTimer(s, now);
  if (current.phase !== 'break') return current;
  return {
    ...current,
    phase: 'completed',
    breakMs: current.breakMs + (now - current.segmentStart),
    segmentStart: now,
    endedAt: now,
  };
}

/**
 * Freezes the session for PROVE IT: closes the open segment and returns a
 * paused snapshot that can later be restored with restoreTimer().
 */
export function suspendTimer(s: TimerState, now: number): TimerState {
  const current = advanceTimer(s, now);
  if (current.phase === 'studying') return pauseTimer(current, now);
  if (current.phase === 'paused') {
    return { ...current, pausedMs: current.pausedMs + (now - current.segmentStart), segmentStart: now };
  }
  if (current.phase === 'break') {
    return { ...current, breakMs: current.breakMs + (now - current.segmentStart), segmentStart: now };
  }
  return current;
}

/**
 * Restores a suspended snapshot. Time spent away (e.g. in the PROVE IT
 * assessment) counts as neither study nor pause.
 */
export function restoreTimer(snapshot: TimerState, now: number): TimerState {
  if (snapshot.phase === 'completed') return snapshot;
  return { ...snapshot, phase: snapshot.phase === 'break' ? 'break' : 'paused', segmentStart: now };
}
