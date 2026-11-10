import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import { createFood, type Food } from "./food";
import { createMoney, createPrice, type Price } from "./money";
import { compareToTargets, createPlanItem, createPlanRef, dayTotals, dayTreat, toPlannedConsumption, type PlanItem, type PlanRef } from "./mealplan";
import { createQuantity } from "./quantity";
import type { Recipe } from "./recipe";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const D = day("2026-11-10");
const rice = value(createFood({ id: "rice", name: "Rice", basis: "g", source: "user", per100: { kcal: 360, protein: 8, carbs: 80, fat: 1 } }));
const foods: ReadonlyMap<string, Food> = new Map([[rice.id, rice]]);
const recipes: ReadonlyMap<string, Recipe> = new Map();
const treat = (id: string, kcal: number, extra: { protein?: number; carbs?: number; fat?: number } = {}): PlanItem =>
  value(createPlanItem({ id, day: D, slot: "dinner", ref: { kind: "free", free: { kcal, source: "estimated", protein: null, carbs: null, fat: null, ...extra } } }));
const riceItem = value(createPlanItem({ id: "r", day: D, slot: "lunch", ref: { kind: "food", foodId: "rice", quantity: value(createQuantity(100, "g")) } }));

describe("a planned treat (free kcal in the plan)", () => {
  it("validates like the meal log: kcal above 0 and bounded, macros known or null", () => {
    expect(createPlanRef({ kind: "free", free: { kcal: 0, source: "declared", protein: null, carbs: null, fat: null } })).toEqual({ ok: false, error: "invalid-free-intake" });
    expect(createPlanRef({ kind: "free", free: { kcal: 20_001, source: "declared", protein: null, carbs: null, fat: null } })).toEqual({ ok: false, error: "invalid-free-intake" });
    const made = value(createPlanRef({ kind: "free", free: { kcal: 800, source: "estimated", protein: null, carbs: null, fat: null } }));
    expect(made).toMatchObject({ kind: "free", free: { kcal: 800, protein: null } });
  });

  it("counts in the day totals with unknown macros left unknown (null is not 0)", () => {
    const totals = value(dayTotals([riceItem, treat("t", 800)], D, foods, recipes));
    expect(totals.nutrients.kcal.total).toBe(360 + 800);
    expect(totals.nutrients.kcal.coverage).toBe(1);
    // The treat gave no protein: the coverage of protein is below 1, never a silent 0.
    expect(totals.nutrients.protein.coverage).toBeLessThan(1);
    expect(totals.items).toBe(2);
  });

  it("is declared against the limits: the treat pushes the day over the kcal limit and the verdict says so", () => {
    const options = { tolerance: 0, minimumCoverage: 0.5 };
    const without = value(dayTotals([riceItem], D, foods, recipes));
    const withTreat = value(dayTotals([riceItem, treat("t", 800)], D, foods, recipes));
    expect(compareToTargets(without.nutrients, { kcal: { max: 1000 } }, options).kcal).toBe("ok");
    expect(compareToTargets(withTreat.nutrients, { kcal: { max: 1000 } }, options).kcal).toBe("over");
  });

  it("has no price: the cost of a priced day becomes a lower bound", () => {
    const prices: ReadonlyMap<string, Price> = new Map([["rice", value(createPrice(value(createMoney(200, "EUR")), value(createQuantity(1, "kg")), "user", D, true))]]);
    const totals = value(dayTotals([riceItem, treat("t", 500)], D, foods, recipes, prices));
    expect(totals.partialCost).toBe(true);
    expect(totals.cost).not.toBeNull();
  });

  it("reserves nothing from the pantry", () => {
    expect(value(toPlannedConsumption([treat("t", 500)], recipes, new Map()))).toEqual([]);
  });

  it("dayTreat declares kcal and unknown macros, and is null without treats", () => {
    expect(dayTreat([riceItem], D)).toBeNull();
    expect(dayTreat([riceItem, treat("a", 500), treat("b", 300, { protein: 5, carbs: 40, fat: 10 })], D)).toEqual({ items: 2, kcal: 800, macrosUnknown: true });
    expect(dayTreat([treat("c", 300, { protein: 5, carbs: 40, fat: 10 })], D)).toEqual({ items: 1, kcal: 300, macrosUnknown: false });
    expect(dayTreat([treat("a", 500)], day("2026-11-11"))).toBeNull();
  });

  it("property: day kcal is the sum of the foods and the treats, whatever the order", () => {
    fc.assert(fc.property(fc.array(fc.integer({ min: 1, max: 3000 }), { minLength: 1, maxLength: 6 }), (kcals) => {
      const items = kcals.map((k, i) => treat(`t${i}`, k));
      const total = value(dayTotals([riceItem, ...items], D, foods, recipes)).nutrients.kcal.total;
      const reversed = value(dayTotals([...items].reverse().concat(riceItem), D, foods, recipes)).nutrients.kcal.total;
      expect(total).toBe(360 + kcals.reduce((a, b) => a + b, 0));
      expect(reversed).toBe(total);
      expect(dayTreat(items, D)?.kcal).toBe(kcals.reduce((a, b) => a + b, 0));
    }));
  });

  it("the PlanRef type includes the free kind", () => {
    const ref: PlanRef = { kind: "free", free: { kcal: 1, protein: null, carbs: null, fat: null, source: "declared" } };
    expect(ref.kind).toBe("free");
  });
});
