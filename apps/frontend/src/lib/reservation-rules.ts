/**
 * Client-side copy of the backend's reservation rules, used to give instant
 * feedback before sending the form. The backend stays the source of truth
 * (and the only place that can detect overlaps reliably).
 */
import { DAY_MS, MINUTE_MS } from './time';

export const RESERVATION_HOURS = [1, 2, 3, 4, 5, 6] as const;
/** Reservations start on a half hour, the grid of the half-hourly forecast (as the backend). */
export const START_GRANULARITY_MINUTES = 30;
export const MAX_DAYS_AHEAD = 30;

export type DraftError = 'START_REQUIRED' | 'START_IN_PAST' | 'START_NOT_ALIGNED' | 'TOO_FAR_AHEAD' | 'INVALID_DURATION';

export function checkDraft(start: Date | null, hours: number, now: Date): DraftError | null {
  if (!start) return 'START_REQUIRED';
  if (!Number.isInteger(hours) || hours < 1 || hours > 6) return 'INVALID_DURATION';
  if (start.getTime() < now.getTime()) return 'START_IN_PAST';
  if (start.getTime() % (START_GRANULARITY_MINUTES * MINUTE_MS) !== 0) return 'START_NOT_ALIGNED';
  if (start.getTime() - now.getTime() > MAX_DAYS_AHEAD * DAY_MS) return 'TOO_FAR_AHEAD';
  return null;
}
