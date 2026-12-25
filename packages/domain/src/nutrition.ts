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

/**
 * Carbohydrates the way Sinew (and European labels) count them, from a total that has the fibre inside, as US labels and
 * tables give it: total − fibre, never below 0, to three decimals. Both values per the same amount.
 */
export function netCarbs(total: number, fibre: number): number {
  return fibre >= total ? 0 : Number((total - fibre).toFixed(3));
}

/** A total built from the parts that have the datum, with how much of the whole that covers. */
export type NutrientTotal = Readonly<{
  /** Sum of the KNOWN parts only: a lower bound when `coverage` is below 1. */
  total: number;
  /** How much of the whole has this datum, from 0 to 1: see `sumNutrients`. Below 1 whenever a part that weighs lacks it. */
  coverage: number;
}>;
export type NutrientTotals = Readonly<Record<NutrientKey, NutrientTotal>>;

/**
 * Adds parts without ever turning unknown into zero: an unknown part adds nothing to `total` and lowers `coverage`.
 * An empty list is complete: nothing is missing from nothing.
 *
 * Coverage weighs parts by energy, since a nutrient missing from a big part matters more than from a small one.
 * A part whose energy is UNKNOWN cannot be weighed by energy, and unknown is not zero (audit M2): such parts weigh
 * 1/n each, the share of a part in a list of n, and the parts with known energy share the rest by energy:
 *
 *   coverage = (E/n) × (energy of known-energy parts that have the datum ÷ their energy)
 *            + (number of unknown-energy parts that have the datum) / n
 *
 * where n counts all parts and E those with known energy. So kcal coverage is the share of parts that have kcal
 * (0 if none has), and with every energy known it is the plain energy share as before. Among known-energy parts
 * whose energy totals 0, the share is by number of parts. A part with known zero energy weighs nothing.
 */
export function sumNutrients(parts: readonly NutrientAmounts[]): NutrientTotals {
  const withEnergy = parts.filter((p) => p.kcal !== null);
  const energyTotal = withEnergy.reduce((s, p) => s + (p.kcal ?? 0), 0);
  const entries = NUTRIENT_KEYS.map((key) => {
    let total = 0;
    let knownEnergy = 0;
    let knownWithEnergy = 0;
    let knownWithoutEnergy = 0;
    for (const part of parts) {
      const v = part[key];
      if (v === null) continue;
      total += v;
      if (part.kcal === null) knownWithoutEnergy += 1;
      else {
        knownWithEnergy += 1;
        knownEnergy += part.kcal;
      }
    }
    const shareWithEnergy = withEnergy.length === 0 ? 0 : energyTotal > 0 ? knownEnergy / energyTotal : knownWithEnergy / withEnergy.length;
    const coverage = parts.length === 0 ? 1 : (withEnergy.length / parts.length) * shareWithEnergy + knownWithoutEnergy / parts.length;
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
