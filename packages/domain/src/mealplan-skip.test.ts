import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import { adherence, createMealLogEntry } from "./checkin";
import { createFood, type Food } from "./food";
import { activePlan, copyDay, createPlanItem, toPlannedConsumption, type PlanItem } from "./mealplan";
import { createQuantity, type Quantity } from "./quantity";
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
const g = (n: number): Quantity => value(createQuantity(n, "g"));
const rice: Food = value(createFood({ id: "rice", name: "Rice", basis: "g", source: "user", per100: { kcal: 360, protein: 8, carbs: 80, fat: 1 } }));
const foods: ReadonlyMap<string, Food> = new Map([[rice.id, rice]]);
const recipes: ReadonlyMap<string, Recipe> = new Map();
const D = day("2026-03-01");
const item = (id: string, grams: number, skipped?: boolean): PlanItem =>
  value(createPlanItem({ id, day: D, slot: "lunch", ref: { kind: "food", foodId: "rice", quantity: g(grams) }, ...(skipped === undefined ? {} : { skipped }) }));

describe("a skipped plan item", () => {
  it("keeps the flag, and an item without it stays without the key (nothing to migrate)", () => {
    expect(item("a", 100, true).skipped).toBe(true);
    expect("skipped" in item("b", 100)).toBe(false);
    expect("skipped" in item("c", 100, false)).toBe(false);
  });

  it("is left out of the active plan, which is the plan without the skipped", () => {
    const plan = [item("a", 100), item("b", 200, true)];
    expect(activePlan(plan).map((i) => i.id)).toEqual(["a"]);
  });

  it("leaves the gap and the adherence count: it is neither eaten nor a deficit", () => {
    const plan = [item("a", 100), item("b", 200, true)];
    const log = [value(createMealLogEntry({ id: "l1", day: D, slot: "lunch", ref: { kind: "food", foodId: "rice", quantity: g(100) }, plannedItemId: "a" }))];
    const a = value(adherence(plan, log, D, foods, recipes));
    expect(a.plannedKcal?.total).toBe(360);
    expect(a.differenceKcal).toBe(0);
    expect([a.plannedItems, a.eatenPlannedItems, a.itemsShare]).toEqual([1, 1, 1]);
  });

  it("a day whose only item is skipped has no plan (null, not 0) and no share", () => {
    const a = value(adherence([item("b", 200, true)], [], D, foods, recipes));
    expect(a).toMatchObject({ plannedKcal: null, differenceKcal: null, plannedItems: 0, itemsShare: null });
  });

  it("reserves nothing from the pantry", () => {
    const planned = value(toPlannedConsumption([item("a", 100), item("b", 200, true)], recipes, new Map()));
    expect(planned.map((p) => p.id)).toEqual(["a:rice"]);
  });

  it("a copy is a fresh intention: not skipped", () => {
    const copies = value(copyDay([item("b", 200, true)], D, day("2026-03-02"), ["n1"]));
    expect(copies.filter((c) => c.id === "n1").map((c) => c.skipped)).toEqual([undefined]);
  });
});
