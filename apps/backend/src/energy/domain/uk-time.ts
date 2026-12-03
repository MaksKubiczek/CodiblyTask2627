/**
 * Calendar helpers for the UK grid day. "Today", "tomorrow" etc. are UK
 * calendar days (Europe/London), not UTC days, so days have 46/48/50
 * half-hour slots depending on daylight-saving transitions.
 */
import { SLOT_MS } from './generation.js';

export const UK_TIME_ZONE = 'Europe/London';

/** ISO calendar date in the UK, e.g. "2026-12-03". */
export type DateKey = string;

const dateKeyFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: UK_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const offsetFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: UK_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export function ukDateKey(instant: Date): DateKey {
  return dateKeyFormat.format(instant);
}

/** UK offset from UTC in minutes at the given instant (0 in winter, 60 in summer). */
function ukOffsetMinutes(instant: Date): number {
  const parts = offsetFormat.formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  const wallClockAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  const instantToMinute = Math.floor(instant.getTime() / 60_000) * 60_000;
  return Math.round((wallClockAsUtc - instantToMinute) / 60_000);
}

/** The instant a UK calendar day starts (local midnight). */
export function startOfUkDay(key: DateKey): Date {
  const [year, month, day] = key.split('-').map(Number);
  const midnightUtc = Date.UTC(year, month - 1, day);
  // UK clocks change at 01:00 UTC, so the offset at UTC midnight is the one in force at local midnight.
  return new Date(midnightUtc - ukOffsetMinutes(new Date(midnightUtc)) * 60_000);
}

export function addDays(key: DateKey, days: number): DateKey {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** Number of half-hour slots in a UK day: 48 normally, 46/50 on DST transitions. */
export function slotsInUkDay(key: DateKey): number {
  return (startOfUkDay(addDays(key, 1)).getTime() - startOfUkDay(key).getTime()) / SLOT_MS;
}

/** Rounds up to the next half-hour boundary (unchanged if already on one). */
export function ceilToSlot(instant: Date): Date {
  return new Date(Math.ceil(instant.getTime() / SLOT_MS) * SLOT_MS);
}
