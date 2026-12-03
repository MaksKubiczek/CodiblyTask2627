import { cleanShare, roundShare } from './generation.js';

describe('cleanShare', () => {
  it('sums exactly biomass, nuclear, hydro, wind and solar', () => {
    expect(
      cleanShare({
        biomass: 5,
        nuclear: 15,
        hydro: 2,
        wind: 30,
        solar: 8,
        gas: 25,
        coal: 1,
        imports: 10,
        other: 4,
      }),
    ).toBe(60);
  });

  it('is 0 for a fully fossil mix and ignores unknown fuels', () => {
    expect(cleanShare({ gas: 90, coal: 5, someNewFuel: 5 })).toBe(0);
  });
});

describe('roundShare', () => {
  it('rounds to two decimals', () => {
    expect(roundShare(33.33333)).toBe(33.33);
    expect(roundShare(66.666)).toBe(66.67);
  });
});
