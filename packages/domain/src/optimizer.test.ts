import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, isIsoDate, type IsoDate } from "./calendar";
import { createFood, type Food, type FoodRole } from "./food";
import { dayTotals, planItemCost } from "./mealplan";
import { createMoney, createPrice, type Money, type Price } from "./money";
import { OPTIMIZE_CHEAPER_ROUNDS, OPTIMIZE_SEEDS, OPTIMIZE_SLACK, optimizeFill, type OptimizeInput, type OptimizeResult } from "./optimizer";
import { createQuantity } from "./quantity";
import type { Result } from "./result";

function must<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(String(r.error));
  return r.value;
}
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const MON = day("2026-11-02");
const eur = (minor: number): Money => must(createMoney(minor, "EUR"));
const perKg = (minor: number): Price => must(createPrice(eur(minor), must(createQuantity(1, "kg")), "user", MON, true));
const food = (id: string, kcal: number, protein: number, carbs: number, fat: number, role: FoodRole): Food => must(createFood({ id, name: id, basis: "g", source: "user", per100: { kcal, protein, carbs, fat }, role }));
const FOODS = new Map([food("chicken", 165, 31, 0, 3.6, "P"), food("salmon", 200, 29, 0, 9, "P"), food("rice", 130, 2.7, 28, 0.3, "C"), food("quinoa", 130, 4.4, 24, 1.9, "C"), food("broccoli", 34, 2.8, 7, 0.4, "V"), food("oil", 884, 0, 0, 100, "F"), food("yogurt", 59, 10, 3.6, 0.4, "D"), food("banana", 89, 1.1, 23, 0.3, "R")].map((f) => [f.id, f]));
// Salmon and quinoa cost several times their equivalents.
const PRICES = new Map<string, Price>([["chicken", perKg(900)], ["salmon", perKg(3500)], ["rice", perKg(200)], ["quinoa", perKg(900)], ["broccoli", perKg(300)], ["oil", perKg(900)], ["yogurt", perKg(500)], ["banana", perKg(180)]]);
const input = (extra: Partial<OptimizeInput> = {}, days = 1): OptimizeInput => ({
  fill: { days: Array.from({ length: days }, (_, i) => addDays(MON, i)), slots: ["breakfast", "lunch", "dinner"], limits: { kcal: { min: 1600, max: 2000 }, protein: { min: 100 } }, foods: FOODS, recipes: new Map(), plan: [], newIds: Array.from({ length: 400 }, (_, i) => `n${String(i)}`) },
  prices: PRICES,
  currency: "EUR",
  priority: "limits",
  ...extra,
});
/** The cost of the entries worked out again, without the optimiser: grams x cents per kg, rounded per entry. */
const costAgain = (r: OptimizeResult, index = 0): number => (r.proposals[index]?.entries ?? []).reduce((sum, e) => (e.ref.kind === "food" ? sum + Number(((e.ref.quantity.amount * (PRICES.get(e.ref.foodId)?.money.minor ?? 0)) / 1000).toFixed(0)) : sum), 0);
const least = (numbers: readonly number[]): number | undefined => [...numbers].sort((a, b) => a - b)[0];

describe("optimizeFill", () => {
  it("never passes a maximum, leaves the plan alone and states how many ways it tried", () => {
    const i = input();
    const before = JSON.stringify(i.fill.plan);
    const r = must(optimizeFill(i));
    expect(r.tried).toBe(OPTIMIZE_SEEDS);
    expect(r.proposals.length).toBeGreaterThan(1);
    for (const p of r.proposals) expect(must(dayTotals(p.entries, MON, FOODS, new Map())).nutrients.kcal.total).toBeLessThanOrEqual(2000);
    expect(JSON.stringify(i.fill.plan)).toBe(before);
    expect(optimizeFill(i)).toEqual(optimizeFill(i));
  });
  it("the cost is the sum of the entries, worked out again by hand", () => {
    const r = must(optimizeFill(input()));
    r.proposals.forEach((p, n) => expect(p.cost?.money.minor).toBe(costAgain(r, n)));
  });
  it("«limits» puts the closest first", () => {
    const d = must(optimizeFill(input())).proposals.map((p) => p.distance);
    expect(d).toEqual([...d].sort((a, b) => a - b));
  });
  it("«cost» finds one at least as cheap as every other of the same closeness, and without the dear salmon", () => {
    const r = must(optimizeFill(input({ priority: "cost" })));
    const closest = least(r.proposals.map((p) => p.distance));
    const [best] = r.proposals;
    expect(r.proposals.every((p) => p.distance <= (closest ?? 0) + OPTIMIZE_SLACK)).toBe(true);
    expect(best?.cost?.money.minor).toBe(least(r.proposals.map((p) => p.cost?.money.minor ?? Infinity)));
    expect(best?.entries.some((e) => e.ref.kind === "food" && e.ref.foodId === "salmon")).toBe(false);
    expect(r.tried).toBeGreaterThan(OPTIMIZE_SEEDS);
    expect(r.tried).toBeLessThanOrEqual(OPTIMIZE_SEEDS + OPTIMIZE_CHEAPER_ROUNDS);
  });
  it("a tiny budget never brings a cheap plate that is far from the limits", () => {
    const tight = must(optimizeFill(input({ priority: "cost", budget: eur(30) })));
    const free = must(optimizeFill(input()));
    expect(tight.proposals[0]?.distance).toBeLessThanOrEqual((free.proposals[0]?.distance ?? 0) + OPTIMIZE_SLACK);
    expect(tight.proposals.every((p) => p.withinBudget === false)).toBe(true);
  });
  it("a proposal within the budget comes before one over it, and a missing price is said, never free", () => {
    const all = must(optimizeFill(input())).proposals.map((p) => p.cost?.money.minor ?? 0);
    const middle = [...all].sort((a, b) => a - b)[(all.length - (all.length % 2)) / 2] as number;
    const flags = must(optimizeFill(input({ budget: eur(middle) }))).proposals.map((p) => p.withinBudget);
    expect(flags[0]).toBe(true);
    expect(flags.lastIndexOf(true)).toBeLessThan(flags.indexOf(false) === -1 ? Infinity : flags.indexOf(false));
    const none = must(optimizeFill(input({ prices: new Map(), budget: eur(100) }))).proposals[0];
    expect([none?.cost, none?.withinBudget]).toEqual([null, null]);
    expect(none?.missingPrice.length).toBeGreaterThan(0);
  });
  it("without foods it proposes nothing; without limits it says so", () => {
    expect(must(optimizeFill(input({ fill: { ...input().fill, foods: new Map() } }))).proposals).toEqual([]);
    expect(optimizeFill(input({ fill: { ...input().fill, limits: {} } }))).toEqual({ ok: false, error: "no-limits" });
  });
  it("for any limits, no maximum is passed and every cost agrees with the entries", () => {
    fc.assert(
      fc.property(fc.integer({ min: 800, max: 3500 }), fc.integer({ min: 40, max: 200 }), fc.constantFrom("limits" as const, "cost" as const), (kcal, protein, priority) => {
        const r = must(optimizeFill(input({ priority, fill: { ...input().fill, limits: { kcal: { max: kcal }, protein: { min: protein }, carbs: { max: 250 } } } })));
        for (const p of r.proposals) {
          const totals = must(dayTotals(p.entries, MON, FOODS, new Map())).nutrients;
          expect(totals.kcal.total).toBeLessThanOrEqual(kcal);
          expect(totals.carbs.total).toBeLessThanOrEqual(250);
          expect(p.cost?.money.minor).toBe(p.entries.reduce((s, e) => s + (must(planItemCost(e, FOODS, new Map(), PRICES)).cost?.money.minor ?? 0), 0));
        }
      }),
      { numRuns: 25 },
    );
  });
});
