import { cleanShare, HOUR_MS, SLOT_MS, type GenerationInterval } from './generation.js';

export interface WindowShare {
  start: Date;
  end: Date;
  /**
   * Average clean-energy share (%) over the half-hour intervals of the window that the
   * forecast covers; null when it covers none of them.
   */
  cleanShare: number | null;
  /** The covered intervals, in order. */
  slots: { from: Date; to: Date; cleanShare: number }[];
  /** Number of half-hour intervals in the window (2 per hour). */
  expectedSlots: number;
}

/**
 * Clean-energy share of a charging window [start, start + hours).
 *
 * The window must start on a half-hour boundary, like reservations do. It then consists of
 * whole forecast intervals, so every interval counts with the same weight and the result is
 * exact for the forecast. (A start at 11:45 would cover half of an interval; weighting it would
 * still assume the mix is constant within the interval, which it is not.)
 *
 * The forecast reaches about two days ahead: intervals it does not cover are left out, and the
 * caller sees from `slots.length` vs `expectedSlots` how much of the window the share is based on.
 */
export function windowCleanShare(intervals: readonly GenerationInterval[], start: Date, hours: number): WindowShare {
  if (start.getTime() % SLOT_MS !== 0) {
    throw new RangeError('The window must start on a half-hour boundary');
  }
  if (!Number.isInteger(hours) || hours < 1) {
    throw new RangeError('hours must be a positive whole number');
  }
  const end = new Date(start.getTime() + hours * HOUR_MS);
  const expectedSlots = hours * 2;

  // Only whole half-hour intervals inside the window; duplicates (if the API ever repeats one) count once.
  const byStart = new Map<number, GenerationInterval>();
  for (const interval of intervals) {
    const from = interval.from.getTime();
    const isSlot = interval.to.getTime() - from === SLOT_MS;
    if (isSlot && from >= start.getTime() && interval.to.getTime() <= end.getTime() && !byStart.has(from)) {
      byStart.set(from, interval);
    }
  }
  const slots = [...byStart.values()]
    .toSorted((a, b) => a.from.getTime() - b.from.getTime())
    .map((i) => ({ from: i.from, to: i.to, cleanShare: cleanShare(i.mix) }));

  const share = slots.length === 0 ? null : slots.reduce((sum, slot) => sum + slot.cleanShare, 0) / slots.length;
  return { start, end, cleanShare: share, slots, expectedSlots };
}
