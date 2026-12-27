import { offToFoodInput, type NutrientKey, type OffProduct } from "@sinew/domain";

/*
  A generic record (USDA) set beside the products Open Food Facts has for similar foods (SNW-722). It is a check on the data, not a
  formula: it only says where the two sources are far apart, so the person looks at the pack. Every product is read with the same
  mapping that saves a product (fibre out of the carbohydrates, salt from sodium), so the two sides count the same thing.
*/

/** Fewer products than this say nothing: one odd product is not a mean. */
export const OFF_COMPARE_MIN_PRODUCTS = 3;
/** A gap is large when it is more than this share of the record's value… */
export const OFF_COMPARE_RELATIVE = 0.3;
/** …and more than this much in the nutrient's own unit (kcal, g): a gap of 0.3 g on 0.4 g of fat is rounding, not a disagreement. */
export const OFF_COMPARE_FLOOR: Readonly<Record<NutrientKey, number>> = { kcal: 20, protein: 2, carbs: 2, fat: 2, fibre: 1, sugars: 2, saturated: 1, salt: 0.2 };

export interface OffComparison {
  readonly field: NutrientKey;
  /** The value of the record, per 100 g. */
  readonly usda: number;
  /** The mean of the products that state it, per 100 g, to two decimals. */
  readonly off: number;
  readonly count: number;
  readonly flagged: boolean;
}

const FIELDS: readonly NutrientKey[] = ["kcal", "protein", "carbs", "fat", "fibre", "sugars", "saturated", "salt"];
const round2 = (n: number): number => Math.round(n * 100) / 100;

export function compareWithOffProducts(usda: Readonly<Partial<Record<NutrientKey, number>>>, products: readonly OffProduct[]): readonly OffComparison[] {
  const mapped = products.filter((p) => p.basis === "g").flatMap((p) => {
    const made = offToFoodInput(p, "compare");
    return made.ok ? [made.value.input.per100] : [];
  });
  const rows: OffComparison[] = [];
  for (const field of FIELDS) {
    const own = usda[field];
    if (own === undefined) continue;
    const values = mapped.flatMap((per100) => {
      const value = per100[field];
      return value === null || value === undefined ? [] : [value];
    });
    if (values.length < OFF_COMPARE_MIN_PRODUCTS) continue;
    const mean = round2(values.reduce((sum, v) => sum + v, 0) / values.length);
    const gap = Math.abs(mean - own);
    rows.push({ field, usda: own, off: mean, count: values.length, flagged: gap > OFF_COMPARE_RELATIVE * own && gap > OFF_COMPARE_FLOOR[field] });
  }
  return rows;
}
