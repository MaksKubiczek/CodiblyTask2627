import { cleanShare, SLOT_MS, type GenerationInterval } from './generation.js';

export const MIN_CHARGING_HOURS = 1;
export const MAX_CHARGING_HOURS = 6;

export interface ChargingWindow {
  start: Date;
  end: Date;
  /** Average clean-energy share over the window's intervals. */
  cleanShare: number;
  slots: { from: Date; to: Date; cleanShare: number }[];
}

export interface SearchRange {
  /** Window may not start before this instant. */
  notBefore: Date;
  /** Window may not end after this instant. */
  notAfter: Date;
}

/** Treat shares closer than this as equal, so float noise never beats an earlier window. */
const EPSILON = 1e-9;

/**
 * Finds the window of `hours` full hours with the highest average clean-energy share.
 *
 * - A window is `hours * 2` consecutive half-hour intervals; it may cross midnight.
 * - Intervals must be contiguous: a window never spans a gap in the data
 *   (the API can omit slots), because the share inside the gap is unknown.
 * - Ties go to the earliest window: charging sooner is better for the user.
 *
 * Runs in O(n) with a sliding sum. Returns null when no complete window fits.
 */
export function findCleanestWindow(
  intervals: readonly GenerationInterval[],
  hours: number,
  range: SearchRange,
): ChargingWindow | null {
  if (!Number.isInteger(hours) || hours < MIN_CHARGING_HOURS || hours > MAX_CHARGING_HOURS) {
    throw new RangeError(`hours must be an integer between ${MIN_CHARGING_HOURS} and ${MAX_CHARGING_HOURS}`);
  }
  const slotsNeeded = hours * 2;

  const slots = intervals
    .filter((i) => i.from >= range.notBefore && i.to <= range.notAfter && i.to.getTime() - i.from.getTime() === SLOT_MS)
    .toSorted((a, b) => a.from.getTime() - b.from.getTime())
    .map((i) => ({ from: i.from, to: i.to, cleanShare: cleanShare(i.mix) }));

  let best: { startIndex: number; sum: number } | null = null;
  let runStart = 0;
  let sum = 0;

  for (let i = 0; i < slots.length; i++) {
    const isContiguous = i > 0 && slots[i].from.getTime() === slots[i - 1].to.getTime();
    if (!isContiguous) {
      runStart = i;
      sum = 0;
    }
    sum += slots[i].cleanShare;
    if (i - runStart + 1 > slotsNeeded) {
      sum -= slots[i - slotsNeeded].cleanShare;
    }
    if (i - runStart + 1 >= slotsNeeded) {
      const startIndex = i - slotsNeeded + 1;
      if (best === null || sum > best.sum + EPSILON) {
        best = { startIndex, sum };
      }
    }
  }

  if (best === null) return null;

  const windowSlots = slots.slice(best.startIndex, best.startIndex + slotsNeeded);
  return {
    start: windowSlots[0].from,
    end: windowSlots[windowSlots.length - 1].to,
    cleanShare: best.sum / slotsNeeded,
    slots: windowSlots,
  };
}
