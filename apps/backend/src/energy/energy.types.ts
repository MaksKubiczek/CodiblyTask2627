/** Response shapes of the energy endpoints (dates are ISO 8601 strings). */

export interface DataFreshness {
  /** When the underlying forecast was fetched from the Carbon Intensity API. */
  dataFetchedAt: string;
  /** True when the API was unreachable and a previously fetched forecast is served. */
  stale: boolean;
}

export interface DailyMixDto {
  /** UK calendar date (Europe/London), e.g. "2026-12-03". */
  date: string;
  /** Average share (%) of each fuel over the day. */
  mix: Record<string, number>;
  /** Average clean-energy share (%), null when no data is available for the day. */
  cleanShare: number | null;
  coverage: { intervals: number; expectedIntervals: number; complete: boolean };
}

export interface EnergyMixResponse extends DataFreshness {
  timezone: string;
  cleanFuels: readonly string[];
  /** Today, tomorrow and the day after tomorrow. */
  days: DailyMixDto[];
  cleanestDate: string | null;
}

export interface SlotDto {
  from: string;
  to: string;
  cleanShare: number;
}

export interface ChargingWindowResponse extends DataFreshness {
  hours: number;
  /** The UK day the search was limited to, or null for "the next 48 hours". */
  date: string | null;
  start: string;
  end: string;
  /** Average clean-energy share (%) over the window. */
  cleanShare: number;
  slots: SlotDto[];
  /** The time range that was searched. */
  searchRange: { from: string; to: string };
}

/** Clean-energy share of a chosen charging window (e.g. the slot being booked). */
export interface WindowShareResponse extends DataFreshness {
  startsAt: string;
  endsAt: string;
  hours: number;
  /**
   * Average clean share (%) over the part of the window the forecast covers; null when the
   * window is beyond the forecast (about two days ahead).
   */
  cleanShare: number | null;
  /** How many of the window's half-hour intervals the share is based on. */
  coverage: { intervals: number; expectedIntervals: number; complete: boolean };
  slots: SlotDto[];
  /**
   * The cleanest window of the same length in the next 48 hours, for comparison; null when
   * the forecast has none.
   */
  cleanest: { start: string; end: string; cleanShare: number } | null;
}

export interface ForecastResponse extends DataFreshness {
  timezone: string;
  intervals: SlotDto[];
}
