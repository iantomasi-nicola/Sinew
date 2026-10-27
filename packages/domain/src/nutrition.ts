/** The nutrients Sinew tracks per food. Energy in kcal, everything else in grams. Micronutrients come later (V1.1). */
export const NUTRIENT_KEYS = ["kcal", "protein", "carbs", "fat", "fibre", "sugars", "saturated", "salt"] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

/** `null` means UNKNOWN. Unknown is never zero: a food without a salt value is not salt-free. */
export type NutrientAmounts = Readonly<Record<NutrientKey, number | null>>;

export function isNutrientKey(value: unknown): value is NutrientKey {
  return typeof value === "string" && (NUTRIENT_KEYS as readonly string[]).includes(value);
}

export function unknownNutrients(): NutrientAmounts {
  return Object.freeze(Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, null])) as Record<NutrientKey, null>);
}

export function scaleNutrients(amounts: NutrientAmounts, factor: number): NutrientAmounts {
  return Object.freeze(
    Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, amounts[k] === null ? null : (amounts[k] as number) * factor])),
  ) as NutrientAmounts;
}

/** A total built from the parts that have the datum, with how much of the whole that covers. */
export type NutrientTotal = Readonly<{
  /** Sum of the KNOWN parts only: a lower bound when `coverage` is below 1. */
  total: number;
  /** Share of the energy of the parts that have this datum, from 0 to 1. With no energy at all, the share of parts that have it. */
  coverage: number;
}>;
export type NutrientTotals = Readonly<Record<NutrientKey, NutrientTotal>>;

/**
 * Adds parts without ever turning unknown into zero: an unknown part adds nothing to `total` and lowers `coverage`.
 * An empty list is complete: nothing is missing from nothing.
 */
export function sumNutrients(parts: readonly NutrientAmounts[]): NutrientTotals {
  const energy = parts.map((p) => p.kcal ?? 0);
  const energyTotal = energy.reduce((s, e) => s + e, 0);
  const entries = NUTRIENT_KEYS.map((key) => {
    let total = 0;
    let known = 0;
    let knownEnergy = 0;
    parts.forEach((part, i) => {
      const v = part[key];
      if (v === null) return;
      total += v;
      known += 1;
      knownEnergy += energy[i] ?? 0;
    });
    const coverage = parts.length === 0 ? 1 : energyTotal > 0 ? knownEnergy / energyTotal : known / parts.length;
    return [key, Object.freeze({ total, coverage })] as const;
  });
  return Object.freeze(Object.fromEntries(entries)) as NutrientTotals;
}

/** A total may be shown as a number only when enough of it is backed by data. */
export function isReliable(total: NutrientTotal, minimumCoverage: number): boolean {
  return total.coverage >= minimumCoverage;
}

/** Divides a total by a positive number of portions, keeping its coverage. */
export function perPortion(totals: NutrientTotals, portions: number): NutrientTotals {
  return Object.freeze(
    Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, Object.freeze({ total: totals[k].total / portions, coverage: totals[k].coverage })])),
  ) as NutrientTotals;
}
