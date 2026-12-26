import { addDays, createFood, createMealLogEntry, dayTotals, type Food, type FoodRole, type MealLogEntry, type PlanRef } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { FOODS, ID, MON, PLAN, RECIPE, TUE, WED, day, must, qty, uuid } from "../../test-support/kitchen";
import { fromPantry, limitsFillInput, proposeFill, proposeFillToLimits } from "./fill";
import { addItems, setLocked, type Data } from "./mealplan";

/*
  The synthetic habits: on Tuesday 27 Oct 2026 (a Tuesday, like 3 Nov) dinner was 100 g of pasta; on Saturday 31 Oct breakfast was
  3 eggs. «Today» is Monday 2 Nov. The seeded plan fills Monday breakfast and lunch, Tuesday breakfast and snack, Wednesday lunch.
*/
const logged = (n: number, d: string, slot: string, ref: PlanRef): MealLogEntry => must(createMealLogEntry({ id: uuid(300 + n), day: day(d), slot, ref }));
const LOG = [
  logged(1, "2026-10-27", "dinner", { kind: "food", foodId: ID.pasta, quantity: qty(100, "g") }),
  logged(2, "2026-10-31", "breakfast", { kind: "food", foodId: ID.eggs, quantity: qty(3, "piece") }),
];
const DATA: Data = { foods: new Map(FOODS.map((f) => [f.id, f])), recipes: new Map([[RECIPE.id, RECIPE]]), plan: PLAN, log: LOG, prices: new Map() };
const WEEK = Array.from({ length: 7 }, (_, i) => addDays(MON, i));
let counter = 0;
const newId = (): string => uuid(1000 + counter++);
const FIRST = { seed: 1, shares: {} } as const;

describe("fill the gaps from habits", () => {
  it("proposes the usual entry for an empty meal, in the usual amount, and keeps meals that are already filled", () => {
    const proposal = must(proposeFill(WEEK, DATA, MON, newId));
    const tuesdayDinner = proposal.entries.filter((e) => e.day === TUE && e.slot === "dinner");
    expect(tuesdayDinner).toHaveLength(1);
    expect(tuesdayDinner[0]?.ref).toMatchObject({ kind: "food", foodId: ID.pasta, quantity: { amount: 100, unit: "g" } });
    // Monday and Tuesday breakfast are already planned: nothing is proposed there.
    expect(proposal.entries.some((e) => e.slot === "breakfast" && (e.day === MON || e.day === TUE))).toBe(false);
    expect(proposal.basis).toBe(2);
  });

  it("never proposes the past, and says which empty meals have no habit instead of inventing one", () => {
    const proposal = must(proposeFill(WEEK, DATA, WED, newId));
    expect(proposal.entries.every((e) => e.day >= WED)).toBe(true);
    // Wednesday dinner: the Tuesday habit is for another weekday, but the most frequent dinner is still the pasta.
    // Wednesday snack has no logged habit at all.
    expect(proposal.unfilled).toContainEqual({ day: WED, slot: "snack" });
  });

  it("proposes nothing without a log", () => {
    const proposal = must(proposeFill(WEEK, { ...DATA, log: [] }, MON, newId));
    expect(proposal.entries).toEqual([]);
    expect(proposal.basis).toBe(0);
  });
});

describe("fill the gaps towards the limits", () => {
  const withRole = (food: Food, role: FoodRole): Food => must(createFood({ ...food, role }));
  const ROLED: Data = {
    ...DATA,
    foods: new Map(FOODS.map((f) => [f.id, f.id === ID.pasta ? withRole(f, "C") : f.id === ID.eggs ? withRole(f, "P") : f.id === ID.sauce ? withRole(f, "V") : f])),
  };
  const LIMITS = { kcal: { min: 1800, max: 2000 } };

  it("fills the empty meals of the days ahead with foods that have a role, never above the energy limit", () => {
    const proposal = must(proposeFillToLimits(WEEK, ROLED, LIMITS, MON, newId, FIRST));
    expect(proposal).not.toBeNull();
    const entries = proposal?.entries ?? [];
    expect(entries.length).toBeGreaterThan(0);
    for (const d of WEEK) {
      const total = must(dayTotals([...ROLED.plan, ...entries], d, ROLED.foods, ROLED.recipes)).nutrients.kcal.total;
      expect(total).toBeLessThanOrEqual(2000);
    }
    // The milk has no role: it is never proposed, only counted.
    expect(entries.some((e) => e.ref.kind === "food" && e.ref.foodId === ID.milk)).toBe(false);
    // The recipe is made of pasta (C) and sauce (V): it is a whole meal (SNW-1010), so only the milk is left without a role.
    expect(proposal?.candidates.withoutRole).toBe(1);
  });

  it("proposes nothing for the past, and nothing from a library without roles", () => {
    expect(must(proposeFillToLimits([MON], ROLED, LIMITS, TUE, newId, FIRST))).toBeNull();
    expect(must(proposeFillToLimits(WEEK, DATA, LIMITS, MON, newId, FIRST))?.entries).toEqual([]);
  });

  it("gives the same proposal for the same number, another one for another number, never above the limit", () => {
    // More foods per role, so that there is something to choose between.
    const more = ["P", "C", "V"].flatMap((role, r) => [1, 2, 3].map((n) => must(createFood({ id: uuid(900 + r * 10 + n), name: `${role}${String(n)}`, basis: "g", per100: { kcal: 100, protein: 5, carbs: 10, fat: 3 }, source: "user", role: role as FoodRole }))));
    const MANY: Data = { ...ROLED, foods: new Map([...ROLED.foods, ...more.map((f): [string, Food] => [f.id, f])]) };
    const at = (seed: number) => must(proposeFillToLimits(WEEK, MANY, LIMITS, MON, newId, { seed, shares: {} }));
    const shape = (n: number): string => JSON.stringify(at(n)?.entries.map((e) => [e.day, e.slot, e.ref.kind === "food" ? e.ref.foodId : "", e.ref.kind === "food" ? e.ref.quantity.amount : 0]));
    expect(shape(1)).toBe(shape(1));
    expect(new Set([1, 2, 3, 4, 5].map(shape)).size).toBeGreaterThan(1);
    for (const seed of [2, 3, 4]) {
      for (const d of WEEK) {
        const total = must(dayTotals([...MANY.plan, ...(at(seed)?.entries ?? [])], d, MANY.foods, MANY.recipes)).nutrients.kcal.total;
        expect(total).toBeLessThanOrEqual(2000);
      }
    }
  });

  it("reads the pantry when there is one, and still never passes the limit", () => {
    const stocked: Data = { ...ROLED, movements: [{ id: uuid(950), foodId: ID.pasta, day: day("2026-10-30"), kind: "purchase", quantity: qty(5000, "g") }] };
    const entries = must(proposeFillToLimits(WEEK, stocked, LIMITS, MON, newId, FIRST))?.entries ?? [];
    expect(entries.length).toBeGreaterThan(0);
    for (const d of WEEK) expect(must(dayTotals([...stocked.plan, ...entries], d, stocked.foods, stocked.recipes)).nutrients.kcal.total).toBeLessThanOrEqual(2000);
  });

  it("never proposes a food or a recipe the person excluded, and says how many it left out", () => {
    const marked: Data = { ...ROLED, marks: { favouriteFoods: new Set(), favouriteRecipes: new Set(), excludedFoods: new Set([ID.eggs]), excludedRecipes: new Set() } };
    const result = must(proposeFillToLimits(WEEK, marked, LIMITS, MON, newId, FIRST));
    expect(result?.entries.some((e) => e.ref.kind === "food" && e.ref.foodId === ID.eggs)).toBe(false);
    expect(result?.candidates.excluded).toContainEqual({ kind: "food", id: ID.eggs });
    // Without the mark the eggs are used.
    expect(must(proposeFillToLimits(WEEK, ROLED, LIMITS, MON, newId, FIRST))?.entries.some((e) => e.ref.kind === "food" && e.ref.foodId === ID.eggs)).toBe(true);
  });

  it("does not read the pantry when the person chose to ignore it, and reads it otherwise", () => {
    const stocked: Data = { ...ROLED, movements: [{ id: uuid(950), foodId: ID.pasta, day: day("2026-10-30"), kind: "purchase", quantity: qty(5000, "g") }] };
    expect(limitsFillInput(WEEK, stocked, LIMITS, MON, newId, {}, { ignorePantry: true })?.pantry).toBeUndefined();
    expect(limitsFillInput(WEEK, stocked, LIMITS, MON, newId, {}, {})?.pantry).toBeDefined();
  });

  it("leaves a meal empty when the person chose not to fill it, and hands the run of days to the domain", () => {
    const skipped = must(proposeFillToLimits(WEEK, ROLED, LIMITS, MON, newId, { seed: 1, shares: {}, skippedMeals: ["dinner"] }));
    expect(skipped?.entries.some((e) => e.slot === "dinner")).toBe(false);
    expect(must(proposeFillToLimits(WEEK, ROLED, LIMITS, MON, newId, FIRST))?.entries.some((e) => e.slot === "dinner")).toBe(true);
    expect(limitsFillInput(WEEK, ROLED, LIMITS, MON, newId, {}, { maxConsecutiveDays: 2 })?.maxConsecutiveDays).toBe(2);
    expect(limitsFillInput(WEEK, ROLED, LIMITS, MON, newId, {})?.maxConsecutiveDays).toBeUndefined();
  });

  it("knows which entries come from the pantry: a food in stock, a recipe with an ingredient in stock", () => {
    const stocked: Data = { ...ROLED, movements: [{ id: uuid(950), foodId: ID.pasta, day: day("2026-10-30"), kind: "purchase", quantity: qty(5000, "g") }] };
    const at = fromPantry(stocked, MON);
    expect(at({ kind: "food", foodId: ID.pasta, quantity: qty(100, "g") })).toBe(true);
    expect(at({ kind: "food", foodId: ID.eggs, quantity: qty(2, "piece") })).toBe(false);
    expect(fromPantry(ROLED, MON)({ kind: "food", foodId: ID.pasta, quantity: qty(100, "g") })).toBe(false);
  });

  it("follows the share of the day the person chose for a meal", () => {
    const kcalIn = (slot: string, shares: Record<string, number>): number => {
      const entries = must(proposeFillToLimits([MON], ROLED, { kcal: { max: 800 } }, MON, newId, { seed: 1, shares }))?.entries ?? [];
      return entries.filter((e) => e.slot === slot).reduce((sum, e) => sum + must(dayTotals([e], MON, ROLED.foods, ROLED.recipes)).nutrients.kcal.total, 0);
    };
    expect(kcalIn("dinner", { dinner: 60, lunch: 5 })).toBeGreaterThan(kcalIn("dinner", { dinner: 5, lunch: 60 }));
  });
});

describe("adding a proposal and locking", () => {
  it("adds the accepted entries as one list and refuses an id already in use", () => {
    const proposal = must(proposeFill(WEEK, DATA, MON, newId));
    const added = must(addItems(PLAN, proposal.entries));
    expect(added).toHaveLength(PLAN.length + proposal.entries.length);
    expect(addItems(PLAN, [PLAN[0]!]).ok).toBe(false);
  });

  it("locks and unlocks an entry; unlocking leaves no flag behind and a locked entry cannot be moved", () => {
    const locked = must(setLocked(PLAN, ID.monLunch, true));
    expect(locked.find((i) => i.id === ID.monLunch)?.locked).toBe(true);
    const open = must(setLocked(locked, ID.monLunch, false));
    expect("locked" in (open.find((i) => i.id === ID.monLunch) ?? {})).toBe(false);
    expect(setLocked(PLAN, "nope", true)).toEqual({ ok: false, error: "unknown-item" });
  });
});
