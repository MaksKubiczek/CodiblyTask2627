import { HttpException } from '@nestjs/common';
import type { Clock } from '../common/clock.js';
import { UpstreamUnavailableError, type CarbonIntensityClient } from './carbon-intensity.client.js';
import { intervalsFrom, mixWithClean } from './domain/test-helpers.js';
import { EnergyService } from './energy.service.js';

/**
 * 3 UK winter days from 2026-12-03, last day partial (43 slots). Day 2 is 60%
 * clean except a 90% stretch 02:00-05:00 (the cleanest window).
 */
function forecast() {
  return [
    ...intervalsFrom('2026-12-03T00:00:00Z', Array.from({ length: 48 }, () => mixWithClean(30))),
    ...intervalsFrom('2026-12-04T00:00:00Z', Array.from({ length: 48 }, (_, i) => mixWithClean(i >= 4 && i < 10 ? 90 : 60))),
    ...intervalsFrom('2026-12-05T00:00:00Z', Array.from({ length: 43 }, () => mixWithClean(45))),
  ];
}

function setup(nowIso = '2026-12-03T18:44:00Z') {
  let now = new Date(nowIso);
  const clock: Clock = { now: () => now };
  const client = { getGeneration: vi.fn().mockResolvedValue(forecast()) };
  const service = new EnergyService(client as unknown as CarbonIntensityClient, clock);
  return {
    service,
    client,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

async function expectApiError(promise: Promise<unknown>, status: number, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(HttpException);
  expect((error as HttpException).getStatus()).toBe(status);
  expect((error as HttpException).getResponse()).toMatchObject({ code });
}

describe('EnergyService', () => {
  describe('getDailyMix', () => {
    it('requests the three UK days and summarises each of them', async () => {
      const { service, client } = setup();

      const result = await service.getDailyMix();

      expect(client.getGeneration).toHaveBeenCalledWith(
        new Date('2026-12-03T00:00:00Z'),
        new Date('2026-12-06T00:00:00Z'),
      );
      expect(result.days.map((d) => [d.date, d.cleanShare, d.coverage.complete])).toEqual([
        ['2026-12-03', 30, true],
        ['2026-12-04', 63.75, true], // (6 × 90 + 42 × 60) / 48
        ['2026-12-05', 45, false],
      ]);
      expect(result.cleanestDate).toBe('2026-12-04');
      expect(result.stale).toBe(false);
    });
  });

  describe('getChargingWindow', () => {
    it('finds the cleanest window starting no earlier than the next half hour', async () => {
      const { service } = setup();

      const result = await service.getChargingWindow(3);

      expect(result).toMatchObject({
        hours: 3,
        start: '2026-12-04T02:00:00.000Z',
        end: '2026-12-04T05:00:00.000Z',
        cleanShare: 90,
        searchRange: { from: '2026-12-03T19:00:00.000Z', to: '2026-12-05T19:00:00.000Z' },
      });
      expect(result.slots).toHaveLength(6);
    });

    it('limits the search to the chosen UK day, including windows that would cross midnight', async () => {
      const { service } = setup();

      const today = await service.getChargingWindow(2, '2026-12-03');
      // From 19:00 (next half hour) to midnight everything is 30% clean; the earliest window wins.
      expect(today).toMatchObject({ date: '2026-12-03', start: '2026-12-03T19:00:00.000Z', cleanShare: 30 });
      expect(today.searchRange).toEqual({ from: '2026-12-03T19:00:00.000Z', to: '2026-12-04T00:00:00.000Z' });

      const tomorrow = await service.getChargingWindow(3, '2026-12-04');
      expect(tomorrow).toMatchObject({ start: '2026-12-04T02:00:00.000Z', cleanShare: 90 });

      const dayAfter = await service.getChargingWindow(6, '2026-12-05');
      expect(dayAfter).toMatchObject({ start: '2026-12-05T00:00:00.000Z', end: '2026-12-05T06:00:00.000Z', cleanShare: 45 });
    });

    it('rejects a day outside the forecast with 422 DATE_OUT_OF_RANGE', async () => {
      const { service } = setup();
      await expectApiError(service.getChargingWindow(1, '2026-12-02'), 422, 'DATE_OUT_OF_RANGE');
      await expectApiError(service.getChargingWindow(1, '2026-12-06'), 422, 'DATE_OUT_OF_RANGE');
    });

    it('answers 422 when too little of the chosen day is left', async () => {
      const { service } = setup('2026-12-03T20:10:00Z');
      // 20:30 to midnight is 3.5 hours.
      await expectApiError(service.getChargingWindow(4, '2026-12-03'), 422, 'INSUFFICIENT_FORECAST_DATA');
      await expect(service.getChargingWindow(3, '2026-12-03')).resolves.toMatchObject({ start: '2026-12-03T20:30:00.000Z' });
    });

    it('answers 422 when the forecast has no window of the requested length', async () => {
      const { service, client } = setup();
      client.getGeneration.mockResolvedValue(intervalsFrom('2026-12-03T20:00:00Z', [mixWithClean(50)]));

      await expectApiError(service.getChargingWindow(1), 422, 'INSUFFICIENT_FORECAST_DATA');
    });
  });

  describe('caching and resilience', () => {
    it('reuses the forecast within the cache TTL and refreshes it afterwards', async () => {
      const { service, client, advance } = setup();

      await service.getDailyMix();
      await service.getChargingWindow(1);
      expect(client.getGeneration).toHaveBeenCalledTimes(1);

      advance(11 * 60 * 1000);
      await service.getDailyMix();
      expect(client.getGeneration).toHaveBeenCalledTimes(2);
    });

    it('shares one upstream request between concurrent callers', async () => {
      const { service, client } = setup();

      await Promise.all([service.getDailyMix(), service.getChargingWindow(2), service.getForecastTimeline()]);

      expect(client.getGeneration).toHaveBeenCalledTimes(1);
    });

    it('serves the last forecast flagged as stale when the API fails', async () => {
      const { service, client, advance } = setup();
      await service.getDailyMix();

      advance(11 * 60 * 1000);
      client.getGeneration.mockRejectedValue(new UpstreamUnavailableError('HTTP 503'));
      const result = await service.getDailyMix();

      expect(result.stale).toBe(true);
      expect(result.dataFetchedAt).toBe('2026-12-03T18:44:00.000Z');
    });

    it('answers 503 when the API fails and nothing is cached', async () => {
      const { service, client } = setup();
      client.getGeneration.mockRejectedValue(new UpstreamUnavailableError('timeout'));

      await expectApiError(service.getDailyMix(), 503, 'ENERGY_DATA_UNAVAILABLE');
    });

    it('does not serve yesterday’s forecast after the UK day changes', async () => {
      const { service, client, advance } = setup('2026-12-03T23:55:00Z');
      await service.getDailyMix();

      advance(10 * 60 * 1000); // 00:05 on 4 December
      client.getGeneration.mockRejectedValue(new UpstreamUnavailableError('timeout'));

      await expectApiError(service.getDailyMix(), 503, 'ENERGY_DATA_UNAVAILABLE');
    });
  });

  describe('getWindowShare', () => {
    it('gives the clean share of the chosen window and the cleanest one for comparison', async () => {
      const { service } = setup();
      // 4 Dec 01:00-03:00: two slots at 60 % and two at 90 % (the 90 % stretch starts at 02:00).
      const result = await service.getWindowShare('2026-12-04T01:00:00Z', 2);

      expect(result).toMatchObject({
        startsAt: '2026-12-04T01:00:00.000Z',
        endsAt: '2026-12-04T03:00:00.000Z',
        hours: 2,
        cleanShare: 75,
        coverage: { intervals: 4, expectedIntervals: 4, complete: true },
        cleanest: { start: '2026-12-04T02:00:00.000Z', end: '2026-12-04T04:00:00.000Z', cleanShare: 90 },
        stale: false,
      });
      expect(result.slots.map((s) => s.cleanShare)).toEqual([60, 60, 90, 90]);
    });

    it('accepts a start with an offset (the same instant)', async () => {
      const { service } = setup();
      const result = await service.getWindowShare('2026-12-04T03:00:00+01:00', 1);
      expect(result.startsAt).toBe('2026-12-04T02:00:00.000Z');
      expect(result.cleanShare).toBe(90);
    });

    it('reports the part of a window that the forecast covers', async () => {
      const { service } = setup();
      // The forecast ends on 5 Dec at 21:30 UK time (43 slots).
      const result = await service.getWindowShare('2026-12-05T21:00:00Z', 2);
      expect(result.cleanShare).toBe(45);
      expect(result.coverage).toEqual({ intervals: 1, expectedIntervals: 4, complete: false });
    });

    it('answers with no share, not an error, for a window beyond the forecast', async () => {
      const { service } = setup();
      const result = await service.getWindowShare('2026-12-20T10:00:00Z', 3);
      expect(result.cleanShare).toBeNull();
      expect(result.coverage).toEqual({ intervals: 0, expectedIntervals: 6, complete: false });
      expect(result.slots).toEqual([]);
    });

    it.each(['2026-12-04T01:15:00Z', '2026-12-04T01:45:00Z'])(
      'rejects a start off the half-hour grid (%s) with 422 START_NOT_ALIGNED',
      async (startsAt) => {
        const { service, client } = setup();
        await expectApiError(service.getWindowShare(startsAt, 1), 422, 'START_NOT_ALIGNED');
        expect(client.getGeneration).not.toHaveBeenCalled();
      },
    );

    it('uses the cached forecast like the other endpoints', async () => {
      const { service, client } = setup();
      await service.getChargingWindow(2);
      await service.getWindowShare('2026-12-04T01:00:00Z', 2);
      expect(client.getGeneration).toHaveBeenCalledTimes(1);
    });
  });

  describe('getForecastTimeline', () => {
    it('returns sorted half-hour clean shares from the start of today', async () => {
      const { service, client } = setup();
      client.getGeneration.mockResolvedValue(
        intervalsFrom('2026-12-02T23:30:00Z', [mixWithClean(10), mixWithClean(20), mixWithClean(30)]).reverse(),
      );

      const result = await service.getForecastTimeline();

      expect(result.intervals).toEqual([
        { from: '2026-12-03T00:00:00.000Z', to: '2026-12-03T00:30:00.000Z', cleanShare: 20 },
        { from: '2026-12-03T00:30:00.000Z', to: '2026-12-03T01:00:00.000Z', cleanShare: 30 },
      ]);
    });
  });
});
