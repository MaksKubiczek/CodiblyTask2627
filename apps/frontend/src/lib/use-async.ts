import { useCallback, useEffect, useState } from 'react';

export interface AsyncState<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload: () => void;
}

interface Settled<T> {
  key: string;
  data?: T;
  error?: unknown;
}

/**
 * Runs an async loader on mount and whenever `deps` (primitives) change.
 * Results of outdated runs are ignored, so a slow response never overwrites a
 * newer one. While reloading, the previous data stays available.
 */
export function useAsync<T>(load: () => Promise<T>, deps: readonly (string | number | undefined)[]): AsyncState<T> {
  const [version, setVersion] = useState(0);
  const [settled, setSettled] = useState<Settled<T>>({ key: '' });
  const key = JSON.stringify([...deps, version]);

  useEffect(() => {
    let current = true;
    load().then(
      (data) => current && setSettled({ key, data }),
      (error: unknown) => current && setSettled((previous) => ({ key, data: previous.data, error })),
    );
    return () => {
      current = false;
    };
    // The key captures every input of the loader.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const loading = settled.key !== key;
  return { data: settled.data, error: loading ? undefined : settled.error, loading, reload };
}
