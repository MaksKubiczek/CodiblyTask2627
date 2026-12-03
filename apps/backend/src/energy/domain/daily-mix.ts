import { cleanShare, type FuelMix, type GenerationInterval } from './generation.js';
import { slotsInUkDay, ukDateKey, type DateKey } from './uk-time.js';

export interface DailyMixSummary {
  date: DateKey;
  /** Average share of each fuel over the day's available intervals; empty when there is no data. */
  mix: FuelMix;
  /** Average clean-energy share, or null when there is no data for the day. */
  cleanShare: number | null;
  /** Data completeness: the API may return a partial day (typically the last forecast day). */
  coverage: {
    intervals: number;
    expectedIntervals: number;
    complete: boolean;
  };
}

/**
 * Averages the generation mix per UK calendar day.
 *
 * All intervals have the same length (30 min), so a plain arithmetic mean of
 * the per-interval shares equals the time-weighted average. Missing intervals
 * are not interpolated: the average covers the available ones and `coverage`
 * tells the client how complete the day is.
 */
export function summarizeDailyMix(intervals: readonly GenerationInterval[], days: readonly DateKey[]): DailyMixSummary[] {
  const byDay = new Map<DateKey, GenerationInterval[]>(days.map((day) => [day, []]));
  for (const interval of intervals) {
    byDay.get(ukDateKey(interval.from))?.push(interval);
  }

  return days.map((date) => {
    const dayIntervals = byDay.get(date) ?? [];
    const expectedIntervals = slotsInUkDay(date);
    const coverage = {
      intervals: dayIntervals.length,
      expectedIntervals,
      complete: dayIntervals.length >= expectedIntervals,
    };

    if (dayIntervals.length === 0) {
      return { date, mix: {}, cleanShare: null, coverage };
    }

    const totals: FuelMix = {};
    for (const { mix } of dayIntervals) {
      for (const [fuel, share] of Object.entries(mix)) {
        totals[fuel] = (totals[fuel] ?? 0) + share;
      }
    }
    // A fuel missing from some interval counts as 0% there, hence divide by the interval count.
    const mix: FuelMix = Object.fromEntries(
      Object.entries(totals).map(([fuel, total]) => [fuel, total / dayIntervals.length]),
    );

    return { date, mix, cleanShare: cleanShare(mix), coverage };
  });
}

/** Date of the day with the highest clean share (days without data are skipped). */
export function cleanestDay(summaries: readonly DailyMixSummary[]): DateKey | null {
  let best: DailyMixSummary | null = null;
  for (const summary of summaries) {
    if (summary.cleanShare !== null && (best === null || summary.cleanShare > (best.cleanShare ?? -Infinity))) {
      best = summary;
    }
  }
  return best?.date ?? null;
}
