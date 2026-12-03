import { cleanestDay, summarizeDailyMix } from './daily-mix.js';
import { intervalsFrom, mixWithClean } from './test-helpers.js';

describe('summarizeDailyMix', () => {
  it('averages each fuel and the clean share over a full day', () => {
    const mixes = Array.from({ length: 48 }, (_, i) =>
      i % 2 === 0 ? { wind: 40, nuclear: 10, gas: 50 } : { wind: 20, nuclear: 10, gas: 70 },
    );
    const [day] = summarizeDailyMix(intervalsFrom('2026-12-03T00:00:00Z', mixes), ['2026-12-03']);

    expect(day.mix).toEqual({ wind: 30, nuclear: 10, gas: 60 });
    expect(day.cleanShare).toBe(40);
    expect(day.coverage).toEqual({ intervals: 48, expectedIntervals: 48, complete: true });
  });

  it('assigns intervals to UK days and ignores intervals outside the requested days', () => {
    // The API returns the slot ending at `from` too (23:30-00:00 of the previous day).
    const intervals = intervalsFrom('2026-12-02T23:30:00Z', [mixWithClean(100), mixWithClean(20), mixWithClean(40)]);
    const [day] = summarizeDailyMix(intervals, ['2026-12-03']);

    expect(day.cleanShare).toBe(30);
    expect(day.coverage.intervals).toBe(2);
  });

  it('averages a partial day over the available intervals and flags it as incomplete', () => {
    const intervals = intervalsFrom('2026-12-05T00:00:00Z', Array.from({ length: 43 }, () => mixWithClean(50)));
    const [day] = summarizeDailyMix(intervals, ['2026-12-05']);

    expect(day.cleanShare).toBe(50);
    expect(day.coverage).toEqual({ intervals: 43, expectedIntervals: 48, complete: false });
  });

  it('treats a fuel missing from some intervals as 0% there', () => {
    const intervals = intervalsFrom('2026-12-03T00:00:00Z', [{ solar: 10, gas: 90 }, { gas: 100 }]);
    const [day] = summarizeDailyMix(intervals, ['2026-12-03']);

    expect(day.mix).toEqual({ solar: 5, gas: 95 });
  });

  it('returns an empty summary for a day without data', () => {
    const [day] = summarizeDailyMix([], ['2026-12-03']);

    expect(day).toEqual({
      date: '2026-12-03',
      mix: {},
      cleanShare: null,
      coverage: { intervals: 0, expectedIntervals: 48, complete: false },
    });
  });
});

describe('cleanestDay', () => {
  it('picks the day with the highest clean share and skips days without data', () => {
    const summaries = summarizeDailyMix(
      [
        ...intervalsFrom('2026-12-03T00:00:00Z', [mixWithClean(30)]),
        ...intervalsFrom('2026-12-04T00:00:00Z', [mixWithClean(55)]),
      ],
      ['2026-12-03', '2026-12-04', '2026-12-05'],
    );

    expect(cleanestDay(summaries)).toBe('2026-12-04');
  });

  it('returns null when no day has data', () => {
    expect(cleanestDay(summarizeDailyMix([], ['2026-12-03']))).toBeNull();
  });
});
