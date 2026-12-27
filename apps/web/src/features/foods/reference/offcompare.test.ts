import { describe, expect, it } from "vitest";
import { offProduct } from "../test-support";
import { compareWithOffProducts, OFF_COMPARE_MIN_PRODUCTS } from "./offcompare";

/* Generic values of a USDA record set beside the mean of similar Open Food Facts products (SNW-722). Numbers worked out by hand. */

const code = (n: number): string => {
  const base = `800555${String(n).padStart(6, "0")}`;
  const sum = [...base].reduce((acc, digit, i) => acc + Number(digit) * (i % 2 === 0 ? 1 : 3), 0);
  return `${base}${String((10 - (sum % 10)) % 10)}`;
};
const product = (n: number, kcal: number | null, protein: number | null, extra: Partial<ReturnType<typeof offProduct>> = {}) =>
  offProduct({ code: code(n), name: `Yogurt ${String(n)}`, nutrients: { energyKcal: kcal, energyKj: null, protein, carbs: 4, carbsTotal: null, fat: 0.2, fibre: null, sugars: null, saturated: null, salt: null, sodium: null }, ...extra });

describe("comparing a generic record with similar Open Food Facts products", () => {
  const usda = { kcal: 61, protein: 10.3, carbs: 3.64, fat: 0.37 };

  it("gives the mean of the products that state the value, how many were used, and flags a large gap", () => {
    const rows = compareWithOffProducts(usda, [product(1, 60, 5), product(2, 66, 6), product(3, 63, 4), product(4, null, 5)]);
    const kcal = rows.find((r) => r.field === "kcal");
    const protein = rows.find((r) => r.field === "protein");
    // kcal: (60 + 66 + 63) / 3 = 63, three products; 2 kcal apart: not a gap.
    expect(kcal).toMatchObject({ usda: 61, off: 63, count: 3, flagged: false });
    // protein: (5 + 6 + 4 + 5) / 4 = 5; 5.3 g below the record, over 30 % and over the 2 g floor: flagged.
    expect(protein).toMatchObject({ usda: 10.3, off: 5, count: 4, flagged: true });
  });

  it("says nothing with fewer than three products for a value, and skips values the record does not have", () => {
    expect(OFF_COMPARE_MIN_PRODUCTS).toBe(3);
    const rows = compareWithOffProducts({ kcal: 61, fibre: 1 }, [product(1, 60, 5), product(2, 62, 5)]);
    expect(rows).toEqual([]);
  });

  it("leaves out products measured per 100 ml and products that cannot be read as foods", () => {
    const rows = compareWithOffProducts({ kcal: 61 }, [product(1, 60, 5), product(2, 62, 5), product(3, 64, 5), product(4, 200, 5, { basis: "ml" }), product(5, 500, 5, { name: "" })]);
    expect(rows).toEqual([{ field: "kcal", usda: 61, off: 62, count: 3, flagged: false }]);
  });

  it("does not flag a small absolute gap on a small value", () => {
    const rows = compareWithOffProducts({ fat: 0.37 }, [product(1, 60, 5), product(2, 60, 5), product(3, 60, 5)].map((p) => ({ ...p, nutrients: { ...p.nutrients, fat: 1 } })));
    expect(rows[0]).toMatchObject({ field: "fat", off: 1, flagged: false });
  });
});
