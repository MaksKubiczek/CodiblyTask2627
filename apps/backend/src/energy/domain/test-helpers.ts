import { SLOT_MS, type FuelMix, type GenerationInterval } from './generation.js';

/** Builds consecutive half-hour intervals starting at `startIso`, one per mix. */
export function intervalsFrom(startIso: string, mixes: FuelMix[]): GenerationInterval[] {
  const start = new Date(startIso).getTime();
  return mixes.map((mix, i) => ({
    from: new Date(start + i * SLOT_MS),
    to: new Date(start + (i + 1) * SLOT_MS),
    mix,
  }));
}

/** A mix whose clean share equals `clean` (rest is gas). */
export function mixWithClean(clean: number): FuelMix {
  return { wind: clean, gas: 100 - clean };
}
