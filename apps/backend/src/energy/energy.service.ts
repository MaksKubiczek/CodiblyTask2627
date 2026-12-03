import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { apiError } from '../common/api-error.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { CarbonIntensityClient, UpstreamUnavailableError } from './carbon-intensity.client.js';
import { findCleanestWindow } from './domain/charging-window.js';
import { cleanestDay, summarizeDailyMix } from './domain/daily-mix.js';
import { CLEAN_FUELS, cleanShare, HOUR_MS, roundShare, type GenerationInterval } from './domain/generation.js';
import { addDays, ceilToSlot, startOfUkDay, UK_TIME_ZONE, ukDateKey } from './domain/uk-time.js';
import type { ChargingWindowResponse, EnergyMixResponse, ForecastResponse, SlotDto } from './energy.types.js';

/** Days shown in the energy mix: today, tomorrow, the day after tomorrow. */
const MIX_DAYS = 3;
/** The charging window is searched in the forecast for the next two days (48 h from now). */
const WINDOW_SEARCH_HORIZON_MS = 48 * HOUR_MS;
/** The forecast is refreshed every 30 min upstream; a short cache spares the public API. */
const CACHE_TTL_MS = 10 * 60 * 1000;

interface ForecastSnapshot {
  /** UK date of "today" the snapshot was fetched for (the cache key). */
  today: string;
  fetchedAt: Date;
  intervals: GenerationInterval[];
}

@Injectable()
export class EnergyService {
  private readonly logger = new Logger(EnergyService.name);
  private cached: ForecastSnapshot | null = null;
  private inFlight: Promise<ForecastSnapshot> | null = null;

  constructor(
    private readonly client: CarbonIntensityClient,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async getDailyMix(): Promise<EnergyMixResponse> {
    const { snapshot, stale } = await this.getForecast();
    const days = Array.from({ length: MIX_DAYS }, (_, i) => addDays(snapshot.today, i));
    const summaries = summarizeDailyMix(snapshot.intervals, days);

    return {
      timezone: UK_TIME_ZONE,
      cleanFuels: CLEAN_FUELS,
      days: summaries.map((day) => ({
        ...day,
        mix: Object.fromEntries(Object.entries(day.mix).map(([fuel, share]) => [fuel, roundShare(share)])),
        cleanShare: day.cleanShare === null ? null : roundShare(day.cleanShare),
      })),
      cleanestDate: cleanestDay(summaries),
      ...freshness(snapshot, stale),
    };
  }

  async getChargingWindow(hours: number): Promise<ChargingWindowResponse> {
    const { snapshot, stale } = await this.getForecast();
    // Charging cannot start in the past: begin at the next half-hour boundary.
    const notBefore = ceilToSlot(this.clock.now());
    const notAfter = new Date(notBefore.getTime() + WINDOW_SEARCH_HORIZON_MS);

    const window = findCleanestWindow(snapshot.intervals, hours, { notBefore, notAfter });
    if (!window) {
      throw apiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'INSUFFICIENT_FORECAST_DATA',
        `The forecast does not contain ${hours} consecutive hour(s) of data in the next 48 hours.`,
      );
    }

    return {
      hours,
      start: window.start.toISOString(),
      end: window.end.toISOString(),
      cleanShare: roundShare(window.cleanShare),
      slots: window.slots.map(toSlotDto),
      searchRange: { from: notBefore.toISOString(), to: notAfter.toISOString() },
      ...freshness(snapshot, stale),
    };
  }

  /** Half-hourly clean share for the three days, e.g. for a timeline chart. */
  async getForecastTimeline(): Promise<ForecastResponse> {
    const { snapshot, stale } = await this.getForecast();
    const from = startOfUkDay(snapshot.today);
    return {
      timezone: UK_TIME_ZONE,
      intervals: snapshot.intervals
        .filter((i) => i.from >= from)
        .toSorted((a, b) => a.from.getTime() - b.from.getTime())
        .map((i) => toSlotDto({ from: i.from, to: i.to, cleanShare: cleanShare(i.mix) })),
      ...freshness(snapshot, stale),
    };
  }

  /**
   * Returns the forecast for today + 2 days, cached for CACHE_TTL_MS.
   * Concurrent callers share one upstream request. If the API fails, the last
   * snapshot for the same day is served (flagged as stale) rather than an error.
   */
  private async getForecast(): Promise<{ snapshot: ForecastSnapshot; stale: boolean }> {
    const now = this.clock.now();
    const today = ukDateKey(now);
    const cached = this.cached?.today === today ? this.cached : null;

    if (cached && now.getTime() - cached.fetchedAt.getTime() < CACHE_TTL_MS) {
      return { snapshot: cached, stale: false };
    }

    try {
      const snapshot = await this.fetchSnapshot(today);
      this.cached = snapshot;
      return { snapshot, stale: false };
    } catch (error) {
      if (!(error instanceof UpstreamUnavailableError)) throw error;
      if (cached) {
        this.logger.warn(`Serving stale forecast from ${cached.fetchedAt.toISOString()}: ${error.message}`);
        return { snapshot: cached, stale: true };
      }
      throw apiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'ENERGY_DATA_UNAVAILABLE',
        'Energy mix data is temporarily unavailable. Please try again in a moment.',
      );
    }
  }

  private fetchSnapshot(today: string): Promise<ForecastSnapshot> {
    this.inFlight ??= this.client
      .getGeneration(startOfUkDay(today), startOfUkDay(addDays(today, MIX_DAYS)))
      .then((intervals) => ({ today, fetchedAt: this.clock.now(), intervals }))
      .finally(() => {
        this.inFlight = null;
      });
    return this.inFlight;
  }
}

function toSlotDto(slot: { from: Date; to: Date; cleanShare: number }): SlotDto {
  return { from: slot.from.toISOString(), to: slot.to.toISOString(), cleanShare: roundShare(slot.cleanShare) };
}

function freshness(snapshot: ForecastSnapshot, stale: boolean) {
  return { dataFetchedAt: snapshot.fetchedAt.toISOString(), stale };
}
