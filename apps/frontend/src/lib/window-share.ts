import { api } from '../api/client';
import { useAsync } from './use-async';

/** A better window is suggested only when it is noticeably cleaner (percentage points). */
export const SUGGEST_MIN_GAIN = 5;

/**
 * The clean share of the window [start, start + hours), loaded whenever the window changes. While
 * a new window loads, the answer for the previous one is not returned: it would describe another time.
 */
export function useWindowShare(start: Date | null, hours: number) {
  const startsAt = start?.toISOString();
  const share = useAsync(
    () => (startsAt ? api.getWindowShare(startsAt, hours) : Promise.resolve(undefined)),
    [startsAt, hours],
  );
  const current = share.data && share.data.startsAt === startsAt && share.data.hours === hours;
  return { data: current ? share.data : undefined, error: share.error, loading: share.loading };
}

/** Energy figures for the window at the point's full power: an upper bound, a car may charge slower. */
export function energyEstimate(powerKw: number, hours: number, cleanShare: number) {
  const total = powerKw * hours;
  return { total, clean: Math.round((total * cleanShare) / 100) };
}

export type WindowShareState = ReturnType<typeof useWindowShare>;
