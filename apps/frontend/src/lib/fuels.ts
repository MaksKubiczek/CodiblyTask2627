import type { MessageKey } from '../i18n/messages';

/**
 * How the fuel mix is drawn. Clean sources get their own colour; fossil and
 * other sources are drawn in greys, so the clean part of every bar stands out
 * and the chart needs no more than 5 hues (the colour order was checked for
 * colour-blind separation). Coal, oil and "other" are tiny in GB and share one
 * grey; the numbers table still lists each of them.
 */
export interface FuelGroup {
  id: string;
  fuels: string[];
  label: MessageKey;
  clean: boolean;
}

export const FUEL_GROUPS: FuelGroup[] = [
  { id: 'wind', fuels: ['wind'], label: 'fuel.wind', clean: true },
  { id: 'solar', fuels: ['solar'], label: 'fuel.solar', clean: true },
  { id: 'hydro', fuels: ['hydro'], label: 'fuel.hydro', clean: true },
  { id: 'biomass', fuels: ['biomass'], label: 'fuel.biomass', clean: true },
  { id: 'nuclear', fuels: ['nuclear'], label: 'fuel.nuclear', clean: true },
  { id: 'gas', fuels: ['gas'], label: 'fuel.gas', clean: false },
  { id: 'imports', fuels: ['imports'], label: 'fuel.imports', clean: false },
  { id: 'other', fuels: ['coal', 'oil', 'other'], label: 'energy.otherFossil', clean: false },
];

/** Translation key of a single fuel as named by the API (unknown fuels fall back to "other"). */
export function fuelLabel(fuel: string): MessageKey {
  const key = `fuel.${fuel}`;
  return (['wind', 'solar', 'hydro', 'biomass', 'nuclear', 'gas', 'imports', 'coal', 'oil'].includes(fuel) ? key : 'fuel.other') as MessageKey;
}

/** Shares per group; fuels the API adds later count towards "other". */
export function groupMix(mix: Record<string, number>): { group: FuelGroup; share: number }[] {
  const known = new Set(FUEL_GROUPS.flatMap((g) => g.fuels));
  return FUEL_GROUPS.map((group) => {
    let share = group.fuels.reduce((sum, fuel) => sum + (mix[fuel] ?? 0), 0);
    if (group.id === 'other') {
      share += Object.entries(mix).reduce((sum, [fuel, value]) => (known.has(fuel) ? sum : sum + value), 0);
    }
    return { group, share };
  });
}

/** Local noon of a UK calendar date key ("2026-12-04"), safe to format in any time zone. */
export function dateKeyToDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}
