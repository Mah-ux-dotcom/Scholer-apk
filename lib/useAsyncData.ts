import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { getDataVersion } from './useStudentData';

const DEFAULT_STALE_MS = 30_000;

export interface AsyncDataState<T> {
  data: T | null;
  error: Error | null;
  /** True only while there is no data yet. */
  loading: boolean;
  /** True during a pull-to-refresh. */
  refreshing: boolean;
  reload: () => void;
  refresh: () => void;
}

function toError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e));
}

/**
 * Loads data for a screen when it gains focus.
 *
 * - The loader is read from a ref, so an inline loader never retriggers loads.
 * - A focus reload is skipped while the data is fresh (< staleMs) and nothing
 *   has been written since (see getDataVersion), avoiding repeat requests
 *   when switching tabs.
 * - Only one request runs at a time; results of superseded requests are dropped.
 */
export function useAsyncData<T>(
  loader: () => Promise<T>,
  staleMs: number = DEFAULT_STALE_MS,
): AsyncDataState<T> {
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const [state, setState] = useState<{
    data: T | null;
    error: Error | null;
    loading: boolean;
    refreshing: boolean;
  }>({ data: null, error: null, loading: true, refreshing: false });

  const requestId = useRef(0);
  const inFlight = useRef(false);
  const lastLoaded = useRef<{ at: number; version: number } | null>(null);

  const run = useCallback(async (mode: 'load' | 'refresh') => {
    const id = ++requestId.current;
    inFlight.current = true;
    setState((s) => ({
      ...s,
      loading: s.data === null,
      refreshing: mode === 'refresh',
    }));
    try {
      const data = await loaderRef.current();
      if (id !== requestId.current) return;
      lastLoaded.current = { at: Date.now(), version: getDataVersion() };
      setState({ data, error: null, loading: false, refreshing: false });
    } catch (e) {
      if (id !== requestId.current) return;
      setState((s) => ({ ...s, error: toError(e), loading: false, refreshing: false }));
    } finally {
      if (id === requestId.current) inFlight.current = false;
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (inFlight.current) return;
      const last = lastLoaded.current;
      if (last && last.version === getDataVersion() && Date.now() - last.at < staleMs) return;
      run('load');
    }, [run, staleMs]),
  );

  const reload = useCallback(() => run('load'), [run]);
  const refresh = useCallback(() => run('refresh'), [run]);

  return { ...state, reload, refresh };
}
