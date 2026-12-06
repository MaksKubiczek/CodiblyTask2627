import { intervalsFrom, mixWithClean } from './test-helpers.js';
import { windowCleanShare } from './window-share.js';

const at = (iso: string) => new Date(iso);

describe('windowCleanShare', () => {
  // 10:00-13:00: 40, 50, 60, 70, 80, 90 % clean.
  const forecast = intervalsFrom('2026-12-06T10:00:00Z', [40, 50, 60, 70, 80, 90].map(mixWithClean));

  it('averages the half-hour intervals of the window with equal weights', () => {
    const result = windowCleanShare(forecast, at('2026-12-06T10:00:00Z'), 2);
    expect(result.cleanShare).toBeCloseTo((40 + 50 + 60 + 70) / 4);
    expect(result.end).toEqual(at('2026-12-06T12:00:00Z'));
    expect(result.slots).toHaveLength(4);
    expect(result.expectedSlots).toBe(4);
  });

  it('works for a window starting on the half hour', () => {
    const result = windowCleanShare(forecast, at('2026-12-06T10:30:00Z'), 1);
    expect(result.cleanShare).toBeCloseTo(55);
    expect(result.slots.map((s) => s.from.toISOString())).toEqual([
      '2026-12-06T10:30:00.000Z',
      '2026-12-06T11:00:00.000Z',
    ]);
  });

  it('ignores intervals touching the window from outside (half-open ranges)', () => {
    // 11:00-12:00 is preceded by 10:30-11:00 and followed by 12:00-12:30: neither counts.
    const result = windowCleanShare(forecast, at('2026-12-06T11:00:00Z'), 1);
    expect(result.cleanShare).toBeCloseTo(65);
  });

  it('uses the covered part when the window reaches beyond the forecast', () => {
    const result = windowCleanShare(forecast, at('2026-12-06T12:00:00Z'), 2);
    expect(result.cleanShare).toBeCloseTo(85);
    expect(result.slots).toHaveLength(2);
    expect(result.expectedSlots).toBe(4);
  });

  it('returns null when the forecast does not cover the window at all', () => {
    const result = windowCleanShare(forecast, at('2026-12-20T10:00:00Z'), 3);
    expect(result.cleanShare).toBeNull();
    expect(result.slots).toEqual([]);
    expect(result.expectedSlots).toBe(6);
  });

  it('skips a gap in the data instead of guessing it', () => {
    const withGap = forecast.filter((i) => i.from.toISOString() !== '2026-12-06T10:30:00.000Z');
    const result = windowCleanShare(withGap, at('2026-12-06T10:00:00Z'), 1);
    expect(result.cleanShare).toBeCloseTo(40);
    expect(result.slots).toHaveLength(1);
  });

  it('counts an interval reported twice only once and does not depend on the input order', () => {
    const messy = [...forecast, forecast[1]].reverse();
    expect(windowCleanShare(messy, at('2026-12-06T10:00:00Z'), 1).cleanShare).toBeCloseTo(45);
  });

  it('ignores intervals that are not 30 minutes long', () => {
    const odd = [{ from: at('2026-12-06T10:00:00Z'), to: at('2026-12-06T11:00:00Z'), mix: mixWithClean(100) }];
    expect(windowCleanShare(odd, at('2026-12-06T10:00:00Z'), 1).cleanShare).toBeNull();
  });

  it.each(['2026-12-06T10:15:00Z', '2026-12-06T10:45:00Z', '2026-12-06T10:00:01Z'])(
    'refuses a window that does not start on a half hour (%s): it would need weights',
    (iso) => {
      expect(() => windowCleanShare(forecast, at(iso), 1)).toThrow(RangeError);
    },
  );

  it.each([0, -1, 1.5])('refuses %s hours', (hours) => {
    expect(() => windowCleanShare(forecast, at('2026-12-06T10:00:00Z'), hours)).toThrow(RangeError);
  });
});
