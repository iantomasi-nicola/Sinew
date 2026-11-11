import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, isIsoDate, type IsoDate } from "./calendar";
import { FILL_ROLE_PORTIONS, FILL_SLOT_SHARES, fillCandidates, fillShares, fillTowardLimits, type FillLimitsInput, type FillLimitsResult } from "./fillplan";
import { createFood, type Food, type FoodInput, type FoodRole } from "./food";
import { createPlanItem, dayTotals, type NutrientTarget, type PlanItem } from "./mealplan";
import type { NutrientKey } from "./nutrition";
import { createQuantity, type Quantity, type Unit } from "./quantity";
import type { Result } from "./result";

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
/** Synthetic values, rounded from ordinary food tables. */
const PER: Readonly<Record<string, Per & { role: FoodRole | null }>> = {
  chicken: { kcal: 165, protein: 31, carbs: 0, fat: 3.6, role: "P" },
  tofu: { kcal: 144, protein: 15, carbs: 3, fat: 9, role: "P" },
  rice: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, role: "C" },
  pasta: { kcal: 158, protein: 5.8, carbs: 31, fat: 0.9, role: "C" },
  oats: { kcal: 389, protein: 17, carbs: 66, fat: 7, role: "C" },
  broccoli: { kcal: 34, protein: 2.8, carbs: 7, fat: 0.4, role: "V" },
  oil: { kcal: 884, protein: 0, carbs: 0, fat: 100, role: "F" },
  yogurt: { kcal: 59, protein: 10, carbs: 3.6, fat: 0.4, role: "D" },
  banana: { kcal: 89, protein: 1.1, carbs: 23, fat: 0.3, role: "R" },
  mystery: { kcal: 200, protein: null, carbs: 10, fat: 10, role: "P" },
  sugar: { kcal: 400, protein: 0, carbs: 100, fat: 0, role: null },
};

function makeFood(id: string, extra: Partial<FoodInput> = {}): Food {
  const p = PER[id];
  if (p === undefined) throw new Error(id);
  return value(createFood({
    id,
    name: id,
    basis: "g",
    source: "user",
    per100: { kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat },
    role: p.role,
    ...(id === "banana" ? { pieceSize: qty(120), portion: { min: qty(1, "piece"), max: qty(2, "piece") } } : {}),
    ...(id === "chicken" ? { portion: { min: qty(100), max: qty(250) } } : {}),
    ...extra,
  }));
}
const FOODS: ReadonlyMap<string, Food> = new Map(Object.keys(PER).map((id) => [id, makeFood(id)]));
const MONDAY = day("2026-11-02");
const WEEK = Array.from({ length: 7 }, (_, i) => addDays(MONDAY, i));
const SLOTS = ["breakfast", "lunch", "dinner", "snack"];
const LIMITS: Partial<Record<NutrientKey, NutrientTarget>> = { kcal: { min: 2000, max: 2400 }, protein: { min: 120, max: 180 }, carbs: { max: 300 }, fat: { max: 80 } };
const ids = (n: number, prefix = "n"): string[] => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
const item = (id: string, d: IsoDate, slot: string, foodId: string, amount: number, unit: Unit = "g"): PlanItem =>
  value(createPlanItem({ id, day: d, slot, ref: { kind: "food", foodId, quantity: qty(amount, unit) } }));

function input(overrides: Partial<FillLimitsInput> = {}): FillLimitsInput {
  return { days: WEEK.slice(0, 3), slots: SLOTS, limits: LIMITS, foods: FOODS, recipes: new Map(), plan: [], newIds: ids(400), seed: 7, ...overrides };
}
const run = (i: FillLimitsInput): FillLimitsResult => value(fillTowardLimits(i));
const totalOn = (plan: readonly PlanItem[], d: IsoDate, key: NutrientKey, foods = FOODS): number => value(dayTotals(plan, d, foods, new Map())).nutrients[key].total;

describe("the food's role and portion range", () => {
  it("are optional: a food without them reads exactly as before", () => {
    const plain = value(createFood({ id: "x", name: "x", basis: "g", source: "user", per100: { kcal: 100 } }));
    expect(plain.role).toBeNull();
    expect(plain.portion).toBeNull();
  });

  it("refuse an unknown role, mixed units, min above max, a piece range without a piece size and a typo-sized range", () => {
    const base = { id: "x", name: "x", basis: "g" as const, source: "user" as const, per100: { kcal: 100 } };
    expect(createFood({ ...base, role: "Z" as FoodRole })).toEqual({ ok: false, error: "invalid-role" });
    expect(createFood({ ...base, portion: { min: qty(50), max: qty(1, "piece") } })).toEqual({ ok: false, error: "invalid-portion" });
    expect(createFood({ ...base, portion: { min: qty(200), max: qty(100) } })).toEqual({ ok: false, error: "invalid-portion" });
    expect(createFood({ ...base, portion: { min: qty(1, "piece"), max: qty(2, "piece") } })).toEqual({ ok: false, error: "invalid-portion" });
    expect(createFood({ ...base, portion: { min: qty(0.05, "kg"), max: qty(0.1, "kg") } })).toEqual({ ok: false, error: "invalid-portion" });
    expect(createFood({ ...base, portion: { min: qty(10), max: qty(6000) } })).toEqual({ ok: false, error: "invalid-portion" });
    expect(createFood({ ...base, portion: { min: qty(0), max: qty(10) } })).toEqual({ ok: false, error: "invalid-portion" });
    expect(value(createFood({ ...base, pieceSize: qty(60), portion: { min: qty(1, "piece"), max: qty(3, "piece") } })).portion?.max.amount).toBe(3);
  });
});

describe("the candidates are built from the foods, never invented", () => {
  it("leaves out foods with no role, counts them, and skips a food missing a limited nutrient (unknown is not zero)", () => {
    const c = fillCandidates(FOODS, ["kcal", "protein", "carbs", "fat"]);
    expect(c.withoutRole).toBe(1);
    expect(c.used.map((x) => x.foodId)).not.toContain("sugar");
    expect(c.skipped).toContainEqual({ foodId: "mystery", reason: "missing-data" });
    // Without a protein limit the mystery food is usable.
    expect(fillCandidates(FOODS, ["kcal"]).used.map((x) => x.foodId)).toContain("mystery");
  });

  it("uses the stated range, and says when it assumed the range of the role", () => {
    const c = fillCandidates(FOODS, ["kcal"]);
    expect(c.used.find((x) => x.foodId === "chicken")).toMatchObject({ min: 100, max: 250, unit: "g", portion: "stated" });
    expect(c.used.find((x) => x.foodId === "banana")).toMatchObject({ min: 1, max: 2, unit: "piece", portion: "stated" });
    expect(c.used.find((x) => x.foodId === "rice")).toMatchObject({ ...FILL_ROLE_PORTIONS.C, portion: "assumed" });
  });

  it("skips a range that holds no rounded portion", () => {
    const narrow = new Map([["rice", makeFood("rice", { portion: { min: qty(11), max: qty(14) } })]]);
    expect(fillCandidates(narrow, ["kcal"]).skipped).toEqual([{ foodId: "rice", reason: "portion-unusable" }]);
  });
});

describe("the share of each meal", () => {
  it("is the default 25/10/35/10/20 % when the plan says nothing, matching Italian labels too", () => {
    const shares = fillShares(["Colazione", "spuntino", "pranzo", "Merenda", "cena", "brunch"], [], FOODS, new Map());
    expect(shares.map((s) => s.share)).toEqual([25, 10, 35, 10, 20, 10]);
    expect(shares.every((s) => s.source === "default")).toBe(true);
    expect(FILL_SLOT_SHARES["lunch"]).toBe(35);
  });

  it("follows the energy already planned in the meals, inside their default mass", () => {
    // lunch 600 kcal on average, dinner 300: together they keep 55 % of the day, split 2:1.
    const plan = [item("a", MONDAY, "lunch", "pasta", 380), item("b", MONDAY, "dinner", "pasta", 190)];
    const shares = fillShares(SLOTS, plan, FOODS, new Map());
    const lunch = shares.find((s) => s.slot === "lunch");
    const dinner = shares.find((s) => s.slot === "dinner");
    expect(lunch?.source).toBe("plan");
    expect((lunch?.share ?? 0) + (dinner?.share ?? 0)).toBeCloseTo(55, 9);
    expect((lunch?.share ?? 0) / (dinner?.share ?? 1)).toBeCloseTo(2, 9);
    expect(shares.find((s) => s.slot === "breakfast")).toEqual({ slot: "breakfast", share: 25, source: "default" });
  });
});

describe("filling towards the limits", () => {
  it("fills the empty meals near the energy limit without passing any maximum", () => {
    const result = run(input());
    expect(result.entries.length).toBeGreaterThan(0);
    for (const d of WEEK.slice(0, 3)) {
      const kcal = totalOn(result.entries, d, "kcal");
      expect(kcal).toBeLessThanOrEqual(2400);
      expect(kcal).toBeGreaterThan(1500);
      expect(totalOn(result.entries, d, "fat")).toBeLessThanOrEqual(80);
      expect(totalOn(result.entries, d, "carbs")).toBeLessThanOrEqual(300);
    }
    expect(result.days.every((d) => d.status === "filled")).toBe(true);
  });

  it("keeps meals that already hold something and plans around them", () => {
    const plan = [item("x1", MONDAY, "lunch", "pasta", 300)];
    const result = run(input({ plan, days: [MONDAY] }));
    expect(result.entries.some((e) => e.slot === "lunch")).toBe(false);
    expect(totalOn([...plan, ...result.entries], MONDAY, "kcal")).toBeLessThanOrEqual(2400);
  });

  it("does not fill a day whose plan lacks the datum of a limited nutrient", () => {
    const plan = [item("x1", MONDAY, "lunch", "mystery", 100)];
    const result = run(input({ plan, days: [MONDAY] }));
    expect(result.entries).toEqual([]);
    expect(result.days[0]?.status).toBe("missing-data");
  });

  it("adds nothing that carries energy to a day already over its maximum, and says so", () => {
    const plan = [item("x1", MONDAY, "lunch", "oil", 300)];
    const result = run(input({ plan, days: [MONDAY] }));
    expect(result.entries).toEqual([]);
    expect(result.days[0]?.alreadyOver).toContain("kcal");
  });

  it("cuts portions to stay under a tight maximum, never below the range", () => {
    const tight = { kcal: { max: 900 } };
    const result = run(input({ limits: tight, days: [MONDAY] }));
    expect(totalOn(result.entries, MONDAY, "kcal")).toBeLessThanOrEqual(900);
    const candidates = fillCandidates(FOODS, ["kcal"]);
    for (const e of result.entries) {
      const ref = e.ref;
      if (ref.kind !== "food") continue;
      const c = candidates.used.find((x) => x.foodId === ref.foodId);
      expect(ref.quantity.amount).toBeGreaterThanOrEqual(c?.min ?? Infinity);
    }
  });

  it("refuses no limits at all, and an inverted limit", () => {
    expect(fillTowardLimits(input({ limits: {} }))).toEqual({ ok: false, error: "no-limits" });
    expect(fillTowardLimits(input({ limits: { kcal: { min: 3000, max: 2000 } } }))).toEqual({ ok: false, error: "invalid-target" });
  });

  it("never changes its inputs", () => {
    const plan = [item("x1", MONDAY, "lunch", "pasta", 300)];
    const frozen = JSON.stringify(plan);
    run(input({ plan }));
    expect(JSON.stringify(plan)).toBe(frozen);
  });
});

// ---------------------------------------------------------------- properties

const roleArb = fc.constantFrom<FoodRole>("P", "C", "V", "F", "R", "D", "S");
const foodArb = (i: number) =>
  fc.record({
    kcal: fc.integer({ min: 10, max: 880 }),
    protein: fc.integer({ min: 0, max: 30 }),
    carbs: fc.integer({ min: 0, max: 30 }),
    fat: fc.integer({ min: 0, max: 30 }),
    role: fc.option(roleArb, { nil: null }),
    portion: fc.option(fc.tuple(fc.integer({ min: 1, max: 300 }), fc.integer({ min: 0, max: 300 })), { nil: null }),
  }).map((r): Food => value(createFood({
    id: `f${i}`,
    name: `f${i}`,
    basis: "g",
    source: "user",
    per100: { kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat },
    role: r.role,
    portion: r.portion === null ? null : { min: qty(r.portion[0]), max: qty(r.portion[0] + r.portion[1]) },
  })));
const libraryArb = fc.integer({ min: 1, max: 9 }).chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => foodArb(i))));
const boundArb = fc.option(fc.integer({ min: 0, max: 3000 }), { nil: undefined });
const limitArb = fc.tuple(boundArb, boundArb).map(([a, b]): NutrientTarget => {
  if (a !== undefined && b !== undefined) return { min: a < b ? a : b, max: a < b ? b : a };
  return { ...(a === undefined ? {} : { min: a }), ...(b === undefined ? {} : { max: b }) };
});
const limitsArb = fc.record({ kcal: limitArb, protein: limitArb, carbs: limitArb, fat: limitArb }).filter((l) => Object.values(l).some((t) => t.min !== undefined || t.max !== undefined));
const caseArb = fc.record({ library: libraryArb, limits: limitsArb, seed: fc.integer({ min: 0, max: 1_000_000 }), existing: fc.integer({ min: 0, max: 3 }) });

type Case = Readonly<{ library: readonly Food[]; limits: Partial<Record<NutrientKey, NutrientTarget>>; seed: number; existing: number }>;

function caseInput(c: Case): FillLimitsInput {
  const foods = new Map(c.library.map((f) => [f.id, f]));
  const first = c.library[0] as Food;
  const plan = Array.from({ length: c.existing }, (_, i) => item(`e${i}`, addDays(MONDAY, i % 2), SLOTS[i] as string, first.id, 50 + 40 * i));
  return { days: [MONDAY, addDays(MONDAY, 1)], slots: SLOTS, limits: c.limits, foods, recipes: new Map(), plan, newIds: ids(300), seed: c.seed };
}

describe("properties of the filling", () => {
  it("never passes a maximum the day was under, and never raises one the day was already over", () => {
    let filled = 0;
    let trimmed = 0;
    fc.assert(fc.property(caseArb, (c) => {
      const i = caseInput(c);
      const result = fillTowardLimits(i);
      if (!result.ok) throw new Error(result.error);
      if (result.value.entries.length > 0) filled += 1;
      if (result.value.days.some((d) => d.trimmed)) trimmed += 1;
      const after = [...i.plan, ...result.value.entries];
      for (const d of i.days) {
        for (const key of ["kcal", "protein", "carbs", "fat"] as const) {
          const max = i.limits[key]?.max;
          if (max === undefined) continue;
          const before = totalOn(i.plan, d, key, i.foods);
          expect(totalOn(after, d, key, i.foods)).toBeLessThanOrEqual(before > max ? before : max);
        }
      }
    }), { seed: 20261111, numRuns: 150 });
    // The property is about real fillings, cut ones included, not about empty proposals.
    expect(filled).toBeGreaterThan(50);
    expect(trimmed).toBeGreaterThan(10);
  });

  it("keeps every portion inside the food's range (stated, or assumed from its role)", () => {
    fc.assert(fc.property(caseArb, (c) => {
      const i = caseInput(c);
      const result = fillTowardLimits(i);
      if (!result.ok) return;
      for (const e of result.value.entries) {
        if (e.ref.kind !== "food") throw new Error("only foods are planned");
        const food = i.foods.get(e.ref.foodId) as Food;
        expect(food.role).not.toBeNull();
        const range = food.portion === null ? FILL_ROLE_PORTIONS[food.role as FoodRole] : { min: food.portion.min.amount, max: food.portion.max.amount };
        expect(e.ref.quantity.amount).toBeGreaterThanOrEqual(range.min);
        expect(e.ref.quantity.amount).toBeLessThanOrEqual(range.max);
        expect(e.ref.quantity.amount % 5).toBe(0);
      }
    }), { seed: 20261112, numRuns: 150 });
  });

  it("is deterministic: the same input and seed give the same proposal", () => {
    fc.assert(fc.property(caseArb, (c) => {
      const i = caseInput(c);
      expect(fillTowardLimits(i)).toEqual(fillTowardLimits(i));
    }), { seed: 20261113, numRuns: 60 });
  });

  it("is idempotent: filling the filled plan proposes nothing", () => {
    fc.assert(fc.property(caseArb, (c) => {
      const i = caseInput(c);
      const first = fillTowardLimits(i);
      if (!first.ok) return;
      const second = fillTowardLimits({ ...i, plan: [...i.plan, ...first.value.entries], newIds: ids(300, "m") });
      expect(second.ok && second.value.entries).toEqual([]);
    }), { seed: 20261114, numRuns: 80 });
  });
});
