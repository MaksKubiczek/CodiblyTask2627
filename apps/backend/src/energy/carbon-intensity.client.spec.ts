import { parseGeneration, toApiTime, UpstreamUnavailableError } from './carbon-intensity.client.js';

describe('Carbon Intensity API mapping', () => {
  it('formats times the way the API expects (no seconds)', () => {
    expect(toApiTime(new Date('2026-12-03T00:00:00.000Z'))).toBe('2026-12-03T00:00Z');
  });

  it('maps intervals and their fuel shares', () => {
    const [interval] = parseGeneration({
      data: [
        {
          from: '2026-12-03T00:00Z',
          to: '2026-12-03T00:30Z',
          generationmix: [
            { fuel: 'wind', perc: 30.5 },
            { fuel: 'gas', perc: 69.5 },
          ],
        },
      ],
    });

    expect(interval).toEqual({
      from: new Date('2026-12-03T00:00:00Z'),
      to: new Date('2026-12-03T00:30:00Z'),
      mix: { wind: 30.5, gas: 69.5 },
    });
  });

  it('skips malformed entries instead of failing the whole response', () => {
    const intervals = parseGeneration({
      data: [
        null,
        { from: 'not a date', to: '2026-12-03T00:30Z', generationmix: [{ fuel: 'wind', perc: 1 }] },
        { from: '2026-12-03T00:30Z', to: '2026-12-03T01:00Z', generationmix: [] },
        { from: '2026-12-03T01:00Z', to: '2026-12-03T01:30Z', generationmix: [{ fuel: 'wind', perc: 'x' }, { fuel: 'solar', perc: 2 }] },
      ],
    });

    expect(intervals).toHaveLength(1);
    expect(intervals[0].mix).toEqual({ solar: 2 });
  });

  it('rejects a response without a data array', () => {
    expect(() => parseGeneration({ error: 'boom' } as never)).toThrow(UpstreamUnavailableError);
  });
});
