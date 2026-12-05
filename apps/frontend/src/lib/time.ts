/** Date helpers. All calendar maths here is in the browser's local time zone. */

export const MINUTE_MS = 60 * 1000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export function startOfDay(date: Date): Date {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  return result;
}

/** Adds calendar days (keeps the wall-clock time across DST changes). */
export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

export function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * HOUR_MS);
}

/** Monday 00:00 of the week containing the date. */
export function startOfWeek(date: Date): Date {
  const day = startOfDay(date);
  return addDays(day, -((day.getDay() + 6) % 7));
}

/** Rounds up to the next multiple of `minutes` (a date already on it is kept). */
export function ceilToMinutes(date: Date, minutes: number): Date {
  const step = minutes * MINUTE_MS;
  return new Date(Math.ceil(date.getTime() / step) * step);
}

const pad = (value: number) => String(value).padStart(2, '0');

/** Every start time of a day as "HH:mm", `stepMinutes` apart: "00:00", "00:30", … "23:30" for 30. */
export function timesOfDay(stepMinutes: number): string[] {
  return Array.from({ length: (24 * 60) / stepMinutes }, (_, i) => {
    const minutes = i * stepMinutes;
    return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  });
}

/** Value for <input type="datetime-local">, e.g. "2026-12-04T18:30". */
export function toDateTimeLocal(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Parses a datetime-local value as local time; null when empty or invalid. */
export function fromDateTimeLocal(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const date = new Date(y, mo - 1, d, h, mi);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Half-open interval overlap: [aStart, aEnd) and [bStart, bEnd). */
export function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

export interface DayBlock<T> {
  item: T;
  /** Offset from the top of the day column, in % of the day. */
  top: number;
  /** Height in % of the day. */
  height: number;
  /** The block continues from the previous day / into the next day. */
  continuesBefore: boolean;
  continuesAfter: boolean;
}

/**
 * Places time ranges into one day column of a calendar, clipping ranges that
 * cross midnight. Uses the real length of the day, so DST days work too.
 */
export function layoutDay<T extends { startsAt: string; endsAt: string }>(items: T[], day: Date): DayBlock<T>[] {
  const dayStart = startOfDay(day);
  const dayEnd = addDays(dayStart, 1);
  const length = dayEnd.getTime() - dayStart.getTime();
  return items.flatMap((item) => {
    const start = new Date(item.startsAt);
    const end = new Date(item.endsAt);
    if (!overlaps(start, end, dayStart, dayEnd)) return [];
    const from = Math.max(start.getTime(), dayStart.getTime());
    const to = Math.min(end.getTime(), dayEnd.getTime());
    return [
      {
        item,
        top: ((from - dayStart.getTime()) / length) * 100,
        height: ((to - from) / length) * 100,
        continuesBefore: start < dayStart,
        continuesAfter: end > dayEnd,
      },
    ];
  });
}
