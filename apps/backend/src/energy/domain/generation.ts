/** Fuels counted as clean energy (task definition). */
export const CLEAN_FUELS = ['biomass', 'nuclear', 'hydro', 'wind', 'solar'] as const;

export type CleanFuel = (typeof CLEAN_FUELS)[number];

/** Percentage share of each fuel in the mix, e.g. `{ wind: 31.2, gas: 40.1 }`. */
export type FuelMix = Record<string, number>;

/** One half-hour settlement period of the GB generation mix. */
export interface GenerationInterval {
  from: Date;
  to: Date;
  mix: FuelMix;
}

export const SLOT_MS = 30 * 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;

const cleanFuelSet: ReadonlySet<string> = new Set(CLEAN_FUELS);

export function isCleanFuel(fuel: string): fuel is CleanFuel {
  return cleanFuelSet.has(fuel);
}

/** Share of clean energy (0-100) in a single mix: sum of the clean fuels' shares. */
export function cleanShare(mix: FuelMix): number {
  let sum = 0;
  for (const [fuel, share] of Object.entries(mix)) {
    if (isCleanFuel(fuel)) sum += share;
  }
  return sum;
}

/** Rounds a percentage for API output (computations use full precision). */
export function roundShare(value: number): number {
  return Math.round(value * 100) / 100;
}
