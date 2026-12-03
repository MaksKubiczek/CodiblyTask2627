import { addDays, ceilToSlot, slotsInUkDay, startOfUkDay, ukDateKey } from './uk-time.js';

describe('UK calendar helpers', () => {
  it('starts a winter day at UTC midnight (GMT)', () => {
    expect(startOfUkDay('2026-12-03').toISOString()).toBe('2026-12-03T00:00:00.000Z');
  });

  it('starts a summer day at 23:00 UTC the previous day (BST)', () => {
    expect(startOfUkDay('2026-07-15').toISOString()).toBe('2026-07-14T23:00:00.000Z');
  });

  it('maps an instant to its UK calendar date, not the UTC one', () => {
    // 23:30 UTC on 14 July is already 00:30 on 15 July in London.
    expect(ukDateKey(new Date('2026-07-14T23:30:00Z'))).toBe('2026-07-15');
    expect(ukDateKey(new Date('2026-12-03T23:30:00Z'))).toBe('2026-12-03');
  });

  it('counts 48 slots on a normal day and 46/50 on DST transition days', () => {
    expect(slotsInUkDay('2026-12-03')).toBe(48);
    expect(slotsInUkDay('2026-03-29')).toBe(46); // clocks go forward
    expect(slotsInUkDay('2026-10-25')).toBe(50); // clocks go back
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('rounds up to the next half-hour boundary', () => {
    expect(ceilToSlot(new Date('2026-12-03T18:44:47Z')).toISOString()).toBe('2026-12-03T19:00:00.000Z');
    expect(ceilToSlot(new Date('2026-12-03T18:30:00Z')).toISOString()).toBe('2026-12-03T18:30:00.000Z');
  });
});
