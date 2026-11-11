import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  AUTOPLAN_DEFAULTS,
  autoPlan,
  type AutoPlanCandidate,
  type AutoPlanInput,
  type AutoPlanResult,
  type AutoPlanSlot,
} from "./autoplan";
import { addDays, isIsoDate, type IsoDate } from "./calendar";
import type { MealLogEntry } from "./checkin";
import { createFood, type Food, type FoodInput } from "./food";
import { createPlanItem, dayTotals, type PlanItem, type PlanRef } from "./mealplan";
import { NUTRIENT_KEYS, type NutrientKey } from "./nutrition";
import { createQuantity, type Quantity, type Unit } from "./quantity";
import { createRecipe, type Recipe } from "./recipe";
import type { Result } from "./result";

/** The auto-fill only plans foods and recipes: these narrow a reference for the assertions. */
const servingsOf = (ref: PlanRef): number => (ref.kind === "recipe" ? ref.servings : Number.NaN);
const recipeIdOf = (ref: PlanRef): string => (ref.kind === "recipe" ? ref.recipeId : "");

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const qty = (amount: number, unit: Unit = "g"): Quantity => value(createQuantity(amount, unit));
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};

type Per = Readonly<{ kcal: number; protein: number | null; carbs: number; fat: number }>;
const PER: Readonly<Record<string, Per>> = {
  chicken: { kcal: 165, protein: 31, carbs: 0, fat: 3.6 },
  tofu: { kcal: 144, protein: 15, carbs: 3, fat: 9 },
  egg: { kcal: 143, protein: 12.6, carbs: 0.7, fat: 9.5 },
  rice: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3 },
  pasta: { kcal: 158, protein: 5.8, carbs: 31, fat: 0.9 },
  oats: { kcal: 389, protein: 17, carbs: 66, fat: 7 },
  broccoli: { kcal: 34, protein: 2.8, carbs: 7, fat: 0.4 },
  zucchini: { kcal: 17, protein: 1.2, carbs: 3.1, fat: 0.3 },
  oil: { kcal: 884, protein: 0, carbs: 0, fat: 100 },
  yogurt: { kcal: 59, protein: 10, carbs: 3.6, fat: 0.4 },
  banana: { kcal: 89, protein: 1.1, carbs: 23, fat: 0.3 },
  mystery: { kcal: 200, protein: null, carbs: 10, fat: 10 },
};
const SIZES: Readonly<Record<string, Partial<Pick<FoodInput, "pieceSize" | "packSize">>>> = {
  egg: { pieceSize: qty(60) },
  banana: { pieceSize: qty(120) },
};

function makeFood(id: string): Food {
  const p = PER[id];
  if (p === undefined) throw new Error(id);
  return value(createFood({
    id,
    name: id,
    basis: "g",
    source: "user",
    per100: { kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat, fibre: 1, sugars: 1, saturated: 0.5, salt: 0.1 },
    ...SIZES[id],
  }));
}
const FOODS: ReadonlyMap<string, Food> = new Map(Object.keys(PER).map((id) => [id, makeFood(id)]));
const BOWL: Recipe = value(createRecipe({
  id: "bowl",
  name: "Tofu bowl",
  servings: 2,
  ingredients: [{ foodId: "tofu", quantity: qty(300) }, { foodId: "rice", quantity: qty(400) }, { foodId: "broccoli", quantity: qty(200) }],
}));
const RECIPES: ReadonlyMap<string, Recipe> = new Map([["bowl", BOWL]]);

const food = (foodId: string, roles: AutoPlanCandidate["roles"], min: number, max: number, unit: Unit = "g"): AutoPlanCandidate =>
  ({ kind: "food", foodId, roles, unit, min, max });
const CANDIDATES: readonly AutoPlanCandidate[] = [
  food("chicken", ["P"], 80, 300),
  food("tofu", ["P"], 80, 350),
  food("egg", ["P"], 1, 4, "piece"),
  food("rice", ["C"], 50, 400),
  food("pasta", ["C"], 50, 350),
  food("oats", ["C"], 30, 150),
  food("broccoli", ["V"], 100, 300),
  food("zucchini", ["V"], 100, 300),
  food("oil", ["F"], 5, 40),
  food("yogurt", ["D"], 100, 400),
  food("banana", ["R"], 1, 2, "piece"),
  { kind: "recipe", recipeId: "bowl", roles: ["P", "C", "V"], min: 0.5, max: 2.5 },
];
const SLOTS: readonly AutoPlanSlot[] = [
  { slot: "breakfast", share: 25, parts: [{ roles: ["C"] }, { roles: ["D", "P"] }, { roles: ["R"], chance: 0.6 }] },
  { slot: "lunch", share: 40, parts: [{ roles: ["P"] }, { roles: ["C"] }, { roles: ["V"] }, { roles: ["F"], chance: 0.75 }] },
  { slot: "dinner", share: 35, parts: [{ roles: ["P"] }, { roles: ["C"] }, { roles: ["V"] }, { roles: ["F"], chance: 0.75 }] },
];
const MONDAY = day("2026-11-02");
const DAYS = [0, 1, 2, 3].map((i) => addDays(MONDAY, i));
const ids = (n: number, prefix = "n"): string[] => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

function baseInput(overrides: Partial<AutoPlanInput> = {}): AutoPlanInput {
  return {
    days: DAYS,
    slots: SLOTS,
    targets: { kcal: { min: 2300, max: 2500 }, protein: { min: 140, max: 170 }, carbs: { min: 250, max: 320 }, fat: { min: 60, max: 85 } },
    targetOptions: { tolerance: 0.05, minimumCoverage: 0.9 },
    foods: FOODS,
    recipes: RECIPES,
    candidates: CANDIDATES,
    existing: [],
    mode: "fill",
    source: "targets",
    newIds: ids(200),
    seed: 42,
    rounding: { step: 5, servingsStep: 0.25 },
    variety: { maxPerDay: 1, maxPerDayByRole: { F: 3 }, maxConsecutiveDays: 2 },
    ...overrides,
  };
}

const run = (input: AutoPlanInput): AutoPlanResult => value(autoPlan(input));
const item = (id: string, d: IsoDate, slot: string, ref: PlanRef, locked?: boolean): PlanItem =>
  value(createPlanItem({ id, day: d, slot, ref, ...(locked === undefined ? {} : { locked }) }));

/** Second road: nutrient totals of a day computed by hand from per-100 g values and grams. */
function handTotals(items: readonly PlanItem[], d: IsoDate): Record<"kcal" | "protein" | "carbs" | "fat", number> {
  const out = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const add = (foodId: string, grams: number): void => {
    const p = PER[foodId];
    if (p === undefined) throw new Error(foodId);
    out.kcal += (p.kcal * grams) / 100;
    out.protein += ((p.protein ?? 0) * grams) / 100;
    out.carbs += (p.carbs * grams) / 100;
    out.fat += (p.fat * grams) / 100;
  };
  for (const i of items) {
    if (i.day !== d || i.ref.kind === "free") continue;
    if (i.ref.kind === "food") {
      const { amount, unit } = i.ref.quantity;
      const grams = unit === "piece" ? amount * (i.ref.foodId === "egg" ? 60 : 120) : amount;
      add(i.ref.foodId, grams);
    } else {
      for (const ing of BOWL.ingredients) add(ing.foodId, (ing.quantity.amount * servingsOf(i.ref)) / BOWL.servings);
    }
  }
  return out;
}

function deepFreezeCopy<T>(x: T): string {
  return JSON.stringify(x, (_k, v: unknown) => (v instanceof Map ? [...v.entries()] : v));
}

describe("autoPlan", () => {
  it("same input and same seed give the same plan; another seed may give another one", () => {
    const a = run(baseInput());
    const b = run(baseInput());
    expect(b).toEqual(a);
    const plans = new Set([1, 2, 3, 4, 5].map((seed) => deepFreezeCopy(run(baseInput({ seed })).items.map((i) => i.ref))));
    expect(plans.size).toBeGreaterThan(1);
  });

  it("does not change its inputs", () => {
    const existing = [item("x1", DAYS[0] as IsoDate, "lunch", { kind: "food", foodId: "chicken", quantity: qty(150) }, true)];
    const input = baseInput({ existing });
    const snapshot = deepFreezeCopy(input);
    run(input);
    expect(deepFreezeCopy(input)).toBe(snapshot);
  });

  it("fills every meal of every day with ids from the caller, in order, and adds no other item", () => {
    const r = run(baseInput());
    expect(r.items.map((i) => i.id)).toEqual(r.report.added);
    expect(r.report.added).toEqual(ids(r.report.added.length));
    for (const d of DAYS) {
      const slots = new Set(r.items.filter((i) => i.day === d).map((i) => i.slot));
      expect([...slots].sort()).toEqual(["breakfast", "dinner", "lunch"]);
    }
  });

  it("keeps locked items and their meal exactly as they are, also with replace", () => {
    const d = DAYS[0] as IsoDate;
    const locked = item("x1", d, "lunch", { kind: "food", foodId: "pasta", quantity: qty(123) }, true);
    const free = item("x2", d, "dinner", { kind: "food", foodId: "chicken", quantity: qty(150) });
    const r = run(baseInput({ existing: [locked, free], mode: "replace" }));
    expect(r.items).toContain(locked);
    expect(r.items.filter((i) => i.day === d && i.slot === "lunch")).toEqual([locked]);
    expect(r.items.some((i) => i.id === "x2")).toBe(false);
    expect(r.report.removed).toEqual(["x2"]);
    expect(r.report.days[0]?.kept).toEqual(["lunch"]);
  });

  it("a planned treat (free kcal) is part of the day: the other meals are filled around it, never over the limit (SNW-643)", () => {
    const d = DAYS[0] as IsoDate;
    const treat = item("tr", d, "dinner", { kind: "free", free: { kcal: 800, protein: null, carbs: null, fat: null, source: "estimated" } }, true);
    const r = run(baseInput({ existing: [treat], days: [d] }));
    expect(r.items).toContain(treat);
    // Second road: the foods by hand plus the declared 800 kcal.
    const total = handTotals(r.items, d).kcal + 800;
    expect(total).toBeLessThanOrEqual(2500 * 1.05);
    // The treat is declared: the dinner it sits in is kept, not planned over.
    expect(r.report.days[0]?.kept).toEqual(["dinner"]);
    const without = run(baseInput({ days: [d] }));
    expect(handTotals(r.items, d).kcal).toBeLessThan(handTotals(without.items, d).kcal);
  });

  it("a locked «Lunch» is never replanned over by a «lunch» slot (audit suspect 3: not confirmed)", () => {
    // Plan slots are free labels compared exactly, everywhere in the plan (moveItem, swapSlots): «Lunch» and «lunch»
    // are two meals. The locked item is kept untouched and nothing is removed; the «lunch» slot is planned beside it.
    const d = DAYS[0] as IsoDate;
    const locked = item("x1", d, "Lunch", { kind: "food", foodId: "pasta", quantity: qty(123) }, true);
    const r = run(baseInput({ existing: [locked], mode: "replace", days: [d] }));
    expect(r.items).toContain(locked);
    expect(r.report.removed).toEqual([]);
  });

  it("fill leaves a meal that has something; replace keeps what was eaten and plans around it", () => {
    const d = DAYS[0] as IsoDate;
    const had = item("x1", d, "dinner", { kind: "food", foodId: "chicken", quantity: qty(150) });
    const filled = run(baseInput({ existing: [had], days: [d] }));
    expect(filled.items.filter((i) => i.slot === "dinner")).toEqual([had]);
    expect(filled.report.days[0]?.kept).toEqual(["dinner"]);

    const replaced = run(baseInput({ existing: [had], days: [d], mode: "replace", eaten: ["x1"] }));
    const dinner = replaced.items.filter((i) => i.slot === "dinner");
    expect(dinner).toContain(had);
    // the eaten chicken covers the protein part: no second protein food is added to that meal
    expect(dinner.filter((i) => i.ref.kind === "food" && ["chicken", "tofu", "egg"].includes(i.ref.foodId))).toEqual([had]);
    expect(replaced.report.removed).toEqual([]);
  });

  it("asks for ids instead of inventing them", () => {
    expect(autoPlan(baseInput({ newIds: ids(3) }))).toEqual({ ok: false, error: "missing-ids" });
    const existing = [item("n0", DAYS[3] as IsoDate, "snack", { kind: "food", foodId: "oats", quantity: qty(40) })];
    expect(autoPlan(baseInput({ existing }))).toEqual({ ok: false, error: "duplicate-id" });
  });

  it("rounds to the declared step, counts pieces whole and stays inside every limit", () => {
    const r = run(baseInput());
    const limits = new Map(CANDIDATES.map((c) => [c.kind === "food" ? c.foodId : c.recipeId, c]));
    for (const i of r.items) {
      if (i.ref.kind === "food") {
        const c = limits.get(i.ref.foodId);
        if (c === undefined || c.kind !== "food") throw new Error("unknown");
        const step = c.unit === "piece" ? 1 : 5;
        expect(i.ref.quantity.unit).toBe(c.unit);
        expect(Number.isInteger(i.ref.quantity.amount / step)).toBe(true);
        expect(i.ref.quantity.amount).toBeGreaterThanOrEqual(c.min);
        expect(i.ref.quantity.amount).toBeLessThanOrEqual(c.max);
      } else {
        expect(Number.isInteger(servingsOf(i.ref) / 0.25)).toBe(true);
        expect(servingsOf(i.ref)).toBeGreaterThanOrEqual(0.5);
        expect(servingsOf(i.ref)).toBeLessThanOrEqual(2.5);
      }
    }
  });

  it("reports totals equal to dayTotals and to a calculation by hand", () => {
    const r = run(baseInput());
    for (const report of r.report.days) {
      const totals = value(dayTotals(r.items, report.day, FOODS, RECIPES));
      expect(report.totals).toEqual(totals);
      const hand = handTotals(r.items, report.day);
      for (const k of ["kcal", "protein", "carbs", "fat"] as const) expect(report.totals.nutrients[k].total).toBeCloseTo(hand[k], 6);
    }
  });

  it("gets close to the targets on an ordinary week and says how close", () => {
    const r = run(baseInput());
    for (const report of r.report.days) {
      expect(report.solver?.converged).toBe(true);
      expect(report.fitted).toEqual(["kcal", "protein", "carbs", "fat"]);
      const kcal = report.totals.nutrients.kcal.total;
      expect(kcal).toBeGreaterThan(2300 * 0.93);
      expect(kcal).toBeLessThan(2500 * 1.07);
      // every not-ok verdict is explained, never hidden
      for (const k of NUTRIENT_KEYS) {
        const d = report.deltas[k];
        if (d !== undefined && d.status !== "ok") expect(report.unreachable.map((u) => u.nutrient)).toContain(k);
      }
    }
  });

  it("solves the portions exactly where an exact answer exists (checked by Cramer's rule)", () => {
    // chicken x g and rice y g: protein 0.31x + 0.027y = P, carbs 0.28y = C. Chosen so that x = 200, y = 250.
    const P = 0.31 * 200 + 0.027 * 250;
    const C = 0.28 * 250;
    const det = 0.31 * 0.28 - 0.027 * 0;
    const x = (P * 0.28 - 0.027 * C) / det;
    const y = (0.31 * C - 0 * P) / det;
    const r = run(baseInput({
      days: [MONDAY],
      slots: [{ slot: "lunch", share: 1, parts: [{ roles: ["P"] }, { roles: ["C"] }] }],
      candidates: [food("chicken", ["P"], 50, 400), food("rice", ["C"], 50, 400)],
      targets: { protein: { min: P, max: P }, carbs: { min: C, max: C } },
      solver: { regularization: 0 },
    }));
    const grams = new Map(r.items.map((i) => [i.ref.kind === "food" ? i.ref.foodId : "", i.ref.kind === "food" ? i.ref.quantity.amount : 0]));
    expect(grams.get("chicken")).toBeCloseTo(x, 6);
    expect(grams.get("rice")).toBeCloseTo(y, 6);
    expect(r.report.days[0]?.solver?.error).toBeLessThan(1e-12);
    expect(r.report.days[0]?.deltas.protein?.status).toBe("ok");
  });

  it("a one-sided target only pushes from its side", () => {
    const r = run(baseInput({
      days: [MONDAY],
      slots: [{ slot: "lunch", share: 1, parts: [{ roles: ["C"] }] }],
      candidates: [food("rice", ["C"], 50, 400)],
      targets: { kcal: { max: 2000 } },
      solver: { regularization: 0.015 },
    }));
    // far below the max, nothing pulls the rice up: it stays at its starting portion, (50 + 400) / 2 rounded
    const rice = r.items[0];
    expect(rice?.ref.kind === "food" ? rice.ref.quantity.amount : 0).toBe(225);
    expect(r.report.days[0]?.deltas.kcal?.status).toBe("ok");
  });

  it("says when a target cannot be reached within the portion limits", () => {
    const r = run(baseInput({ days: [MONDAY], targets: { kcal: { min: 9000, max: 9500 } } }));
    const report = r.report.days[0];
    expect(report?.deltas.kcal?.status).toBe("under");
    expect(report?.unreachable).toContainEqual({ nutrient: "kcal", reason: "bounds" });
  });

  it("never counts an unknown nutrient as zero: it is not aimed at and the report says the data is missing", () => {
    const r = run(baseInput({
      days: [MONDAY],
      slots: [{ slot: "lunch", share: 1, parts: [{ roles: ["P"] }, { roles: ["C"] }] }],
      candidates: [food("mystery", ["P"], 50, 300), food("rice", ["C"], 50, 400)],
    }));
    const report = r.report.days[0];
    expect(report?.notFitted).toEqual(["protein"]);
    expect(report?.fitted).toEqual(["kcal", "carbs", "fat"]);
    expect(report?.totals.nutrients.protein.coverage).toBeLessThan(1);
    expect(report?.unreachable).toContainEqual({ nutrient: "protein", reason: "missing-data" });
  });

  it("prefers a food with complete data over one that lacks a targeted nutrient", () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const r = run(baseInput({ seed, days: [MONDAY], candidates: [...CANDIDATES, food("mystery", ["P"], 50, 300)] }));
      expect(r.items.some((i) => i.ref.kind === "food" && i.ref.foodId === "mystery")).toBe(false);
    }
  });

  it("respects the variety limits, and gives way only when nothing else fits, saying so", () => {
    const r = run(baseInput({
      days: [0, 1, 2, 3, 4, 5].map((i) => addDays(MONDAY, i)),
      candidates: CANDIDATES.filter((c) => c.kind === "food"),
      variety: { maxPerDay: 1, maxPerDayByRole: { F: 3 }, maxConsecutiveDays: 1 },
    }));
    const used = (d: IsoDate): string[] => r.items.filter((i) => i.day === d && i.ref.kind === "food").map((i) => (i.ref.kind === "food" ? i.ref.foodId : ""));
    expect(r.report.days[0]?.relaxed).toEqual([]);
    let relaxations = 0;
    for (let i = 0; i < 6; i += 1) {
      const d = addDays(MONDAY, i);
      const rules = new Set(r.report.days[i]?.relaxed.map((x) => x.rule));
      relaxations += rules.size;
      const today = used(d).filter((id) => id !== "oil");
      if (!rules.has("per-day")) expect(new Set(today).size).toBe(today.length);
      if (i === 0 || rules.has("consecutive-days")) continue;
      const yesterday = new Set(used(addDays(MONDAY, i - 1)));
      for (const id of today) expect(yesterday.has(id)).toBe(false);
    }
    // three carbs for three meals a day cannot all change every day: the rule had to give way somewhere, and says so
    expect(relaxations).toBeGreaterThan(0);
  });

  it("never plans what is excluded, nor a recipe that contains it", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const r = run(baseInput({ seed, preferences: { excludedFoods: ["tofu", "pasta"] } }));
      for (const i of r.items) {
        expect(i.ref.kind === "food" ? ["tofu", "pasta"].includes(i.ref.foodId) : recipeIdOf(i.ref) === "bowl").toBe(false);
      }
    }
  });

  it("with replace, a weight of 0 for what the meal had makes the new plan avoid it", () => {
    const d = DAYS[0] as IsoDate;
    const had = item("x1", d, "lunch", { kind: "food", foodId: "chicken", quantity: qty(150) });
    for (const seed of [1, 2, 3, 4, 5]) {
      const r = run(baseInput({ seed, days: [d], existing: [had], mode: "replace", weights: { previous: 0 } }));
      expect(r.items.some((i) => i.slot === "lunch" && i.ref.kind === "food" && i.ref.foodId === "chicken")).toBe(false);
    }
  });

  it("prefers what is at home, through the stock projection", () => {
    const today = MONDAY;
    const pantry = {
      today,
      specs: [{ foodId: "tofu", baseUnit: "g" as const }],
      movements: [{ id: "m1", foodId: "tofu", day: addDays(today, -1), kind: "purchase" as const, quantity: qty(2000) }],
    };
    const planned = (seed: number, withPantry: boolean): string[] => {
      const r = run(baseInput({
        seed,
        days: [today],
        candidates: CANDIDATES.filter((c) => c.kind === "food"),
        weights: { pantry: 1000 },
        ...(withPantry ? { pantry } : {}),
      }));
      // the first meal's dairy-or-protein part: tofu competes there with yogurt, chicken and eggs
      return r.items.filter((i) => i.slot === "breakfast").flatMap((i) => (i.ref.kind === "food" ? [i.ref.foodId] : []));
    };
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    const at = seeds.filter((s) => planned(s, true).includes("tofu")).length;
    const without = seeds.filter((s) => planned(s, false).includes("tofu")).length;
    expect(at).toBe(seeds.length);
    expect(without).toBeLessThan(seeds.length);
  });

  it("from the habits: the latest same weekday's meal, with the usual portions, and no calculation", () => {
    const log: MealLogEntry[] = [
      { id: "l1", day: addDays(MONDAY, -7), slot: "breakfast", ref: { kind: "food", foodId: "oats", quantity: qty(60) } },
      { id: "l2", day: addDays(MONDAY, -7), slot: "breakfast", ref: { kind: "food", foodId: "yogurt", quantity: qty(150) } },
      { id: "l3", day: addDays(MONDAY, -14), slot: "breakfast", ref: { kind: "food", foodId: "oats", quantity: qty(80) } },
      { id: "l4", day: addDays(MONDAY, -14), slot: "breakfast", ref: { kind: "food", foodId: "yogurt", quantity: qty(150) } },
      { id: "l5", day: addDays(MONDAY, -2), slot: "breakfast", ref: { kind: "food", foodId: "egg", quantity: qty(2, "piece") } },
      { id: "l6", day: addDays(MONDAY, -3), slot: "breakfast", ref: { kind: "food", foodId: "egg", quantity: qty(2, "piece") } },
      { id: "l7", day: addDays(MONDAY, -4), slot: "breakfast", ref: { kind: "food", foodId: "egg", quantity: qty(3, "piece") } },
    ];
    const r = run(baseInput({
      days: [MONDAY, addDays(MONDAY, 1)],
      source: "habits",
      habits: { log, window: { from: addDays(MONDAY, -28), to: addDays(MONDAY, -1) } },
    }));
    const breakfast = (d: IsoDate): PlanRef[] => r.items.filter((i) => i.day === d && i.slot === "breakfast").map((i) => i.ref);
    // Monday: the Mondays had oats + yogurt; usual oats = lower median of 60 and 80
    expect(breakfast(MONDAY)).toEqual([
      { kind: "food", foodId: "oats", quantity: qty(60) },
      { kind: "food", foodId: "yogurt", quantity: qty(150) },
    ]);
    // Tuesday: no Tuesday in the log, the commonest combination is eggs alone (3 days), 2 pieces usually
    expect(breakfast(addDays(MONDAY, 1))).toEqual([{ kind: "food", foodId: "egg", quantity: qty(2, "piece") }]);
    expect(r.report.days[0]?.unfilled).toEqual([
      { slot: "lunch", roles: [], reason: "no-habit" },
      { slot: "dinner", roles: [], reason: "no-habit" },
    ]);
    expect(r.report.days[0]?.solver).toBeNull();
  });

  it("says which part could not be filled", () => {
    const r = run(baseInput({
      days: [MONDAY],
      slots: [{ slot: "snack", share: 1, parts: [{ roles: ["S"] }, { roles: ["R"] }] }],
    }));
    expect(r.report.days[0]?.unfilled).toEqual([{ slot: "snack", roles: ["S"], reason: "no-candidate" }]);
    expect(r.items.map((i) => (i.ref.kind === "food" ? i.ref.foodId : ""))).toEqual(["banana"]);
  });

  it("rejects input it cannot plan honestly", () => {
    const e = (o: Partial<AutoPlanInput>): unknown => {
      const r = autoPlan(baseInput(o));
      return r.ok ? "ok" : r.error;
    };
    expect(e({ days: [] })).toBe("no-days");
    expect(e({ seed: 1.5 })).toBe("invalid-seed");
    expect(e({ rounding: { step: 0, servingsStep: 1 } })).toBe("invalid-step");
    expect(e({ slots: [...SLOTS, SLOTS[0] as AutoPlanSlot] })).toBe("duplicate-slot");
    expect(e({ slots: [{ slot: "x", share: 0, parts: [{ roles: ["P"] }] }] })).toBe("invalid-share");
    expect(e({ slots: [{ slot: "x", share: 1, parts: [{ roles: ["P"], chance: 2 }] }] })).toBe("invalid-part");
    expect(e({ candidates: [food("chicken", ["P"], 300, 100)] })).toBe("invalid-candidate");
    expect(e({ candidates: [food("chicken", ["P"], 1, 3)] })).toBe("invalid-candidate");
    expect(e({ candidates: [food("chicken", ["P"], 1, 3, "piece")] })).toBe("conversion-required");
    expect(e({ candidates: [food("ghost", ["P"], 10, 30)] })).toBe("unknown-food");
    expect(e({ candidates: [food("rice", ["C"], 50, 100), food("rice", ["C"], 50, 100)] })).toBe("duplicate-candidate");
    expect(e({ targets: { kcal: { min: 3000, max: 2000 } } })).toBe("invalid-target");
    expect(e({ variety: { maxPerDay: 0, maxConsecutiveDays: 1 } })).toBe("invalid-variety");
    expect(e({ source: "habits" })).toBe("habits-required");
    expect(e({ solver: { trials: 0 } })).toBe("invalid-option");
  });

  it("exposes its defaults as data", () => {
    expect(AUTOPLAN_DEFAULTS.solver.trials).toBeGreaterThan(0);
    expect(Object.isFrozen(AUTOPLAN_DEFAULTS.weights)).toBe(true);
  });

  it("properties: finite, non-negative, on step and inside limits; totals agree; locked items intact; deterministic", () => {
    const limits = new Map(CANDIDATES.map((c) => [c.kind === "food" ? c.foodId : c.recipeId, c]));
    fc.assert(
      fc.property(
        fc.integer({ min: -1_000_000, max: 1_000_000 }),
        fc.integer({ min: 1200, max: 4000 }),
        fc.integer({ min: 60, max: 260 }),
        fc.integer({ min: 1, max: 3 }),
        fc.boolean(),
        (seed, kcal, protein, nDays, replace) => {
          const days = Array.from({ length: nDays }, (_, i) => addDays(MONDAY, i));
          const locked = item("L", MONDAY, "lunch", { kind: "food", foodId: "pasta", quantity: qty(100) }, true);
          const input = baseInput({
            seed,
            days,
            existing: [locked],
            mode: replace ? "replace" : "fill",
            targets: { kcal: { min: kcal * 0.95, max: kcal * 1.05 }, protein: { min: protein } },
            solver: { trials: 3 },
          });
          const r = run(input);
          expect(run(input)).toEqual(r);
          expect(r.items).toContain(locked);
          for (const i of r.items) {
            const amount = i.ref.kind === "food" ? i.ref.quantity.amount : servingsOf(i.ref);
            expect(Number.isFinite(amount) && amount > 0).toBe(true);
            if (i === locked) continue;
            const c = limits.get(i.ref.kind === "food" ? i.ref.foodId : recipeIdOf(i.ref));
            if (c === undefined) throw new Error("unknown");
            expect(amount).toBeGreaterThanOrEqual(c.min);
            expect(amount).toBeLessThanOrEqual(c.max);
          }
          for (const report of r.report.days) {
            expect(report.totals).toEqual(value(dayTotals(r.items, report.day, FOODS, RECIPES)));
            const hand = handTotals(r.items, report.day);
            for (const k of ["kcal", "protein", "carbs", "fat"] as const satisfies readonly NutrientKey[]) {
              const t = report.totals.nutrients[k].total;
              expect(Number.isFinite(t) && t >= 0).toBe(true);
              expect(t).toBeCloseTo(hand[k], 6);
            }
          }
        },
      ),
      { numRuns: 40 },
    );
  });
});
