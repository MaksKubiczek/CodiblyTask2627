import { ceilToMinutes, fromDateTimeLocal, layoutDay, overlaps, startOfWeek, timesOfDay, toDateTimeLocal } from './time';

describe('time helpers', () => {
  it('rounds up to the next half hour and keeps aligned times', () => {
    expect(ceilToMinutes(new Date('2026-12-04T10:01:00Z'), 30).toISOString()).toBe('2026-12-04T10:30:00.000Z');
    expect(ceilToMinutes(new Date('2026-12-04T10:30:00Z'), 30).toISOString()).toBe('2026-12-04T10:30:00.000Z');
    expect(ceilToMinutes(new Date('2026-12-04T10:30:00.001Z'), 30).toISOString()).toBe('2026-12-04T11:00:00.000Z');
  });

  it('round-trips datetime-local values and rejects invalid ones', () => {
    const date = new Date(2026, 11, 4, 18, 30);
    expect(toDateTimeLocal(date)).toBe('2026-12-04T18:30');
    expect(fromDateTimeLocal('2026-12-04T18:30')?.getTime()).toBe(date.getTime());
    expect(fromDateTimeLocal('')).toBeNull();
    expect(fromDateTimeLocal('04.12.2026 18:30')).toBeNull();
  });

  it('starts the week on Monday, also for a Sunday', () => {
    expect(startOfWeek(new Date(2026, 11, 6, 15)).getDate()).toBe(30); // Sun 6 Dec -> Mon 30 Nov
    expect(startOfWeek(new Date(2026, 11, 7, 0)).getDate()).toBe(7);
  });

  it('treats ranges as half-open, so back-to-back slots do not overlap', () => {
    const at = (h: number) => new Date(2026, 11, 4, h);
    expect(overlaps(at(10), at(12), at(12), at(13))).toBe(false);
    expect(overlaps(at(10), at(12), at(11), at(13))).toBe(true);
  });

  it('splits a reservation that crosses midnight between two day columns', () => {
    const range = { startsAt: new Date(2026, 11, 4, 22).toISOString(), endsAt: new Date(2026, 11, 5, 2).toISOString() };
    const [first] = layoutDay([range], new Date(2026, 11, 4));
    const [second] = layoutDay([range], new Date(2026, 11, 5));
    expect(first).toMatchObject({ top: (22 / 24) * 100, height: (2 / 24) * 100, continuesAfter: true });
    expect(second).toMatchObject({ top: 0, height: (2 / 24) * 100, continuesBefore: true });
    expect(layoutDay([range], new Date(2026, 11, 6))).toEqual([]);
  });

  it('uses the real length of a DST day (25 hours in October in the UK)', () => {
    const range = { startsAt: '2026-10-25T00:00:00Z', endsAt: '2026-10-25T05:00:00Z' };
    const [block] = layoutDay([range], new Date(2026, 9, 25));
    // 00:00 UTC is 01:00 BST, one hour after local midnight; the day has 25 hours.
    expect(block.top).toBeCloseTo((1 / 25) * 100);
    expect(block.height).toBeCloseTo((5 / 25) * 100);
  });
});

describe('timesOfDay', () => {
  it('lists every half hour of a day', () => {
    const times = timesOfDay(30);
    expect(times).toHaveLength(48);
    expect(times.slice(0, 3)).toEqual(['00:00', '00:30', '01:00']);
    expect(times.at(-1)).toBe('23:30');
    expect(timesOfDay(15)).toHaveLength(96);
  });
});
