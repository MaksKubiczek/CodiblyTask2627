import { dateKeyToDate, groupMix } from './fuels';

describe('groupMix', () => {
  it('keeps clean fuels apart and folds coal, oil, other and unknown fuels together', () => {
    const groups = Object.fromEntries(
      groupMix({ wind: 40, gas: 30, coal: 1, oil: 0.5, other: 0.5, imports: 10, geothermal: 2 }).map((g) => [g.group.id, g.share]),
    );
    expect(groups).toMatchObject({ wind: 40, gas: 30, imports: 10, other: 4, solar: 0 });
  });
});

describe('dateKeyToDate', () => {
  it('returns the same calendar day in local time', () => {
    const date = dateKeyToDate('2026-12-04');
    expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([2026, 11, 4]);
  });
});
