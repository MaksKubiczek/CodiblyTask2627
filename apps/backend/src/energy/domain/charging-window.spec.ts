import { findCleanestWindow } from './charging-window.js';
import { intervalsFrom, mixWithClean } from './test-helpers.js';

const wideRange = {
  notBefore: new Date('2000-01-01T00:00:00Z'),
  notAfter: new Date('2100-01-01T00:00:00Z'),
};

/** Consecutive intervals from 2026-12-04T00:00Z with the given clean shares. */
function series(cleanShares: number[], startIso = '2026-12-04T00:00:00Z') {
  return intervalsFrom(startIso, cleanShares.map(mixWithClean));
}

describe('findCleanestWindow', () => {
  it('uses two half-hour intervals per hour and averages their clean share', () => {
    //                     00:00 00:30 01:00 01:30 02:00 02:30
    const intervals = series([10, 20, 80, 60, 30, 10]);

    const window = findCleanestWindow(intervals, 1, wideRange);

    expect(window?.start.toISOString()).toBe('2026-12-04T01:00:00.000Z');
    expect(window?.end.toISOString()).toBe('2026-12-04T02:00:00.000Z');
    expect(window?.cleanShare).toBe(70);
    expect(window?.slots).toHaveLength(2);
  });

  it('finds a multi-hour window by the best average, not the best single slot', () => {
    // A lone 100% spike loses to a steadily clean stretch for a 2 h window.
    const intervals = series([0, 100, 0, 0, 60, 60, 60, 60, 0]);

    const window = findCleanestWindow(intervals, 2, wideRange);

    expect(window?.start.toISOString()).toBe('2026-12-04T02:00:00.000Z');
    expect(window?.end.toISOString()).toBe('2026-12-04T04:00:00.000Z');
    expect(window?.cleanShare).toBe(60);
  });

  it('can start on one day and end on the next', () => {
    const intervals = series([10, 10, 90, 90, 10, 10], '2026-12-04T23:00:00Z');

    const window = findCleanestWindow(intervals, 1, wideRange);

    expect(window?.start.toISOString()).toBe('2026-12-05T00:00:00.000Z');
    const crossing = findCleanestWindow(series([10, 90, 90, 10], '2026-12-04T23:00:00Z'), 1, wideRange);
    expect(crossing?.start.toISOString()).toBe('2026-12-04T23:30:00.000Z');
    expect(crossing?.end.toISOString()).toBe('2026-12-05T00:30:00.000Z');
  });

  it('never spans a gap in the data', () => {
    // 01:00-01:30 is missing: 80 and 90 around the gap (avg 85) must not form a window.
    const intervals = [...series([10, 80]), ...series([90, 10, 60, 60], '2026-12-04T01:30:00Z')];

    const window = findCleanestWindow(intervals, 1, wideRange);

    expect(window?.start.toISOString()).toBe('2026-12-04T02:30:00.000Z');
    expect(window?.cleanShare).toBe(60);
  });

  it('prefers the earliest window on a tie', () => {
    const window = findCleanestWindow(series([50, 50, 50, 50, 50, 50]), 1, wideRange);

    expect(window?.start.toISOString()).toBe('2026-12-04T00:00:00.000Z');
  });

  it('only considers windows inside the search range', () => {
    const intervals = series([99, 99, 10, 20, 30, 40, 99, 99]);

    const window = findCleanestWindow(intervals, 1, {
      notBefore: new Date('2026-12-04T01:00:00Z'),
      notAfter: new Date('2026-12-04T03:00:00Z'),
    });

    expect(window?.start.toISOString()).toBe('2026-12-04T02:00:00.000Z');
    expect(window?.cleanShare).toBe(35);
  });

  it('handles the longest window (6 h = 12 intervals) and unsorted input', () => {
    const intervals = series(Array.from({ length: 24 }, (_, i) => (i >= 6 && i < 18 ? 80 : 20))).reverse();

    const window = findCleanestWindow(intervals, 6, wideRange);

    expect(window?.start.toISOString()).toBe('2026-12-04T03:00:00.000Z');
    expect(window?.end.toISOString()).toBe('2026-12-04T09:00:00.000Z');
    expect(window?.cleanShare).toBe(80);
  });

  it('returns null when there is not enough contiguous data', () => {
    expect(findCleanestWindow(series([50, 50, 50]), 2, wideRange)).toBeNull();
    expect(findCleanestWindow([], 1, wideRange)).toBeNull();
  });

  it.each([0, 7, 1.5])('rejects an invalid duration of %s hours', (hours) => {
    expect(() => findCleanestWindow(series([50, 50]), hours, wideRange)).toThrow(RangeError);
  });
});
