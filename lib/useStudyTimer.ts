import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import {
  advanceTimer,
  pauseTimer,
  resumeTimer,
  skipBreak as skipBreakTimer,
  type TimerState,
} from './studyTimer';

const TICK_MS = 250;

/**
 * React wrapper around the pure timer state machine. It only keeps time; it
 * performs no side effects. Callers react to `state.phase === 'completed'`
 * in their own effect.
 */
export function useStudyTimer(initialState: () => TimerState) {
  const [state, setState] = useState(initialState);
  const [now, setNow] = useState(() => Date.now());

  const tick = useCallback(() => {
    const t = Date.now();
    setNow(t);
    setState((s) => advanceTimer(s, t));
  }, []);

  const running = state.phase !== 'completed';

  useEffect(() => {
    if (!running) return;
    const id = setInterval(tick, TICK_MS);
    return () => clearInterval(id);
  }, [running, tick]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (status) => {
      if (status === 'active') tick();
    });
    return () => sub.remove();
  }, [tick]);

  const pause = useCallback(() => setState((s) => pauseTimer(s, Date.now())), []);
  const resume = useCallback(() => setState((s) => resumeTimer(s, Date.now())), []);
  const skipBreak = useCallback(() => setState((s) => skipBreakTimer(s, Date.now())), []);

  return { state, setState, now, pause, resume, skipBreak };
}
