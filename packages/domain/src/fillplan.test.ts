import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, isIsoDate, type IsoDate } from "./calendar";
import { FILL_RECIPE_PORTION, FILL_ROLE_PORTIONS, FILL_SHORT_TOLERANCE, FILL_SLOT_SHARES, fillCandidates, fillShares, fillTowardLimits, type FillLimitsInput, type FillLimitsResult } from "./fillplan";
import { createFood, type Food, type FoodInput, type FoodRole } from "./food";
import { createPlanItem, dayTotals, type NutrientTarget, type PlanItem } from "./mealplan";
import type { NutrientKey } from "./nutrition";
import { createQuantity, type Quantity, type Unit } from "./quantity";
import { createRecipe, type Recipe, type RecipeInput } from "./recipe";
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
const totalOn = (plan: readonly PlanItem[], d: IsoDate, key: NutrientKey, foods = FOODS, recipes: ReadonlyMap<string, Recipe> = new Map()): number => value(dayTotals(plan, d, foods, recipes)).nutrients[key].total;
const makeRecipe = (id: string, extra: Partial<RecipeInput> = {}): Recipe =>
  value(createRecipe({ id, name: id, servings: 2, ingredients: [{ foodId: "pasta", quantity: qty(160) }, { foodId: "chicken", quantity: qty(200) }], ...extra }));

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
    expect(c.used.map((x) => x.id)).not.toContain("sugar");
    expect(c.skipped).toContainEqual({ kind: "food", id: "mystery", reason: "missing-data" });
    // Without a protein limit the mystery food is usable.
    expect(fillCandidates(FOODS, ["kcal"]).used.map((x) => x.id)).toContain("mystery");
  });

  it("uses the stated range, and says when it assumed the range of the role", () => {
    const c = fillCandidates(FOODS, ["kcal"]);
    expect(c.used.find((x) => x.id === "chicken")).toMatchObject({ min: 100, max: 250, unit: "g", portion: "stated" });
    expect(c.used.find((x) => x.id === "banana")).toMatchObject({ min: 1, max: 2, unit: "piece", portion: "stated" });
    expect(c.used.find((x) => x.id === "rice")).toMatchObject({ ...FILL_ROLE_PORTIONS.C, portion: "assumed" });
  });

  it("skips a range that holds no rounded portion", () => {
    const narrow = new Map([["rice", makeFood("rice", { portion: { min: qty(11), max: qty(14) } })]]);
    expect(fillCandidates(narrow, ["kcal"]).skipped).toEqual([{ kind: "food", id: "rice", reason: "portion-unusable" }]);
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
      const c = candidates.used.find((x) => x.id === ref.foodId);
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

describe("recipes as candidates", () => {
  const withRole = (id: string, extra: Partial<RecipeInput> = {}): Recipe => makeRecipe(id, { role: "P", ...extra });

  it("need a role: a recipe without one is counted and never used", () => {
    const recipes = new Map([["plain", makeRecipe("plain", { ingredients: [{ foodId: "pasta", quantity: qty(160) }] })], ["main", withRole("main")]]);
    const c = fillCandidates(FOODS, ["kcal"], { recipes });
    expect(c.used.filter((x) => x.kind === "recipe").map((x) => x.id)).toEqual(["main"]);
    expect(c.withoutRole).toBe(2);
  });

  it("use the stated range of servings, or the assumed 1-2, rounded to halves", () => {
    const recipes = new Map([["assumed", withRole("assumed")], ["stated", withRole("stated", { portion: { min: 0.7, max: 3.2 } })]]);
    const c = fillCandidates(FOODS, ["kcal"], { recipes });
    expect(c.used.find((x) => x.id === "assumed")).toMatchObject({ kind: "recipe", unit: "serving", min: 1, max: 2, portion: "assumed" });
    expect(c.used.find((x) => x.id === "stated")).toMatchObject({ min: 1, max: 3, portion: "stated" });
  });

  it("are skipped when an ingredient lacks a limited datum, and left out when excluded or when an ingredient is", () => {
    const gap = withRole("gap", { ingredients: [{ foodId: "mystery", quantity: qty(100) }] });
    const recipes = new Map([["gap", gap], ["a", withRole("a")], ["b", withRole("b")], ["c", withRole("c")]]);
    const c = fillCandidates(FOODS, ["kcal", "protein"], { recipes, excludedRecipes: ["a"], excludedFoods: ["pasta"] });
    expect(c.skipped).toContainEqual({ kind: "recipe", id: "gap", reason: "missing-data" });
    expect(c.excluded).toEqual(expect.arrayContaining([{ kind: "recipe", id: "a" }, { kind: "recipe", id: "b" }, { kind: "recipe", id: "c" }, { kind: "food", id: "pasta" }]));
    expect(c.used.some((x) => x.kind === "recipe")).toBe(false);
  });

  it("are planned, in whole or half servings, under every maximum", () => {
    // Only the recipe can be the protein of lunch: no food has the role P.
    const foods = new Map([...FOODS].filter(([id]) => PER[id]?.role !== "P"));
    const dish = makeRecipe("dish", { role: "P", ingredients: [{ foodId: "rice", quantity: qty(120) }, { foodId: "broccoli", quantity: qty(200) }], portion: { min: 1, max: 2 } });
    const recipes = new Map([["dish", dish]]);
    const result = run(input({ foods, recipes, days: [MONDAY], limits: { kcal: { max: 2000 } } }));
    const planned = result.entries.filter((e) => e.ref.kind === "recipe");
    expect(planned.length).toBeGreaterThan(0);
    for (const e of planned) {
      if (e.ref.kind === "recipe") expect([1, 1.5, 2]).toContain(e.ref.servings);
    }
    expect(totalOn(result.entries, MONDAY, "kcal", foods, recipes)).toBeLessThanOrEqual(2000);
  });
});

describe("a recipe that is a whole meal (SNW-1010)", () => {
  // Pasta (carbohydrate) and broccoli (vegetable) and no role of its own: it covers both parts of a meal.
  const whole = makeRecipe("whole", { ingredients: [{ foodId: "pasta", quantity: qty(160) }, { foodId: "broccoli", quantity: qty(200) }] });
  const withWhole = new Map([[whole.id, whole]]);

  it("takes the roles of its ingredients when it has none declared, and a recipe with a role keeps it", () => {
    const c = fillCandidates(FOODS, ["kcal"], { recipes: withWhole });
    expect(c.used.find((u) => u.id === "whole")?.roles).toEqual(["C", "V"]);
    const declared = fillCandidates(FOODS, ["kcal"], { recipes: new Map([["whole", makeRecipe("whole", { role: "P", ingredients: [{ foodId: "pasta", quantity: qty(160) }, { foodId: "broccoli", quantity: qty(200) }] })]]) });
    expect(declared.used.find((u) => u.id === "whole")?.roles).toEqual(["P"]);
  });

  it("a recipe of one role of ingredients and no declared role is still counted as without a role", () => {
    const single = makeRecipe("one", { ingredients: [{ foodId: "pasta", quantity: qty(160) }] });
    const base = fillCandidates(FOODS, ["kcal"]).withoutRole;
    expect(fillCandidates(FOODS, ["kcal"], { recipes: new Map([["one", single]]) }).withoutRole).toBe(base + 1);
  });

  it("is never added on top of other foods for the parts it covers", () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const r = run(input({ days: WEEK, seed, recipes: withWhole, slots: ["lunch", "dinner"], limits: { kcal: { max: 2400 } } }));
      for (const d of WEEK) {
        for (const slot of ["lunch", "dinner"]) {
          const meal = r.entries.filter((e) => e.day === d && e.slot === slot);
          if (!meal.some((e) => e.ref.kind === "recipe")) continue;
          const roles = meal.flatMap((e) => (e.ref.kind === "food" ? [FOODS.get(e.ref.foodId)?.role] : []));
          expect(roles).not.toContain("C");
          expect(roles).not.toContain("V");
        }
      }
    }
  });
});

describe("the shares the athlete chose", () => {
  it("replace the plan's and the default share of those meals, and say so", () => {
    const shares = fillShares(SLOTS, [], FOODS, new Map(), undefined, { lunch: 50, dinner: 5 });
    expect(shares.find((s) => s.slot === "lunch")).toEqual({ slot: "lunch", share: 50, source: "custom" });
    expect(shares.find((s) => s.slot === "dinner")).toEqual({ slot: "dinner", share: 5, source: "custom" });
    expect(shares.find((s) => s.slot === "breakfast")).toEqual({ slot: "breakfast", share: 25, source: "default" });
  });

  it("move the energy of the proposal to the meals that got the larger share", () => {
    const big = run(input({ days: [MONDAY], slots: ["lunch", "dinner"], customShares: { lunch: 80, dinner: 20 }, limits: { kcal: { max: 1200 } } }));
    const kcal = (slot: string): number => big.entries.filter((e) => e.slot === slot).reduce((a, e) => a + totalOn([e], MONDAY, "kcal"), 0);
    expect(kcal("lunch")).toBeGreaterThan(kcal("dinner"));
  });

  it("refuse a share that is zero, negative or not a number", () => {
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(fillTowardLimits(input({ customShares: { lunch: bad } }))).toEqual({ ok: false, error: "invalid-share" });
    }
  });
});

describe("what is at home", () => {
  it("is preferred when choosing between foods of the same role, and never lets a maximum be passed", () => {
    const pantry = {
      today: MONDAY,
      specs: [{ foodId: "tofu", baseUnit: "g" as const }],
      movements: [{ id: "m1", foodId: "tofu", day: addDays(MONDAY, -1), kind: "purchase" as const, quantity: qty(9000) }],
    };
    const days = WEEK;
    const withTofu = (seeds: readonly number[], at: boolean): number =>
      seeds.filter((seed) => {
        const r = run(input({ days, seed, slots: ["lunch"], limits: { kcal: { max: 2400 } }, ...(at ? { pantry } : {}) }));
        for (const d of days) expect(totalOn(r.entries, d, "kcal")).toBeLessThanOrEqual(2400);
        return r.entries.some((e) => e.ref.kind === "food" && e.ref.foodId === "tofu");
      }).length;
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(withTofu(seeds, true)).toBeGreaterThan(withTofu(seeds, false));
  });
});

describe("the favourites the athlete marked", () => {
  it("are preferred when choosing between foods of the same role", () => {
    const days = WEEK;
    const withTofu = (seeds: readonly number[], favourite: boolean): number =>
      seeds.filter((seed) => run(input({ days, seed, slots: ["lunch"], limits: { kcal: { max: 2400 } }, ...(favourite ? { favouriteFoods: ["tofu"] } : {}) })).entries.some((e) => e.ref.kind === "food" && e.ref.foodId === "tofu")).length;
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(withTofu(seeds, true)).toBeGreaterThan(withTofu(seeds, false));
  });
});

describe("the longest run of days a food may come back", () => {
  it("is the athlete's number: with 1 a food is not proposed on two days in a row when another one fits, and the default allows it", () => {
    const two = new Map(["chicken", "tofu"].map((id) => [id, FOODS.get(id) as Food]));
    const repeats = (maxConsecutiveDays?: number): number => {
      const r = run(input({ days: WEEK, foods: two, slots: ["lunch"], limits: { kcal: { max: 2400 } }, ...(maxConsecutiveDays === undefined ? {} : { maxConsecutiveDays }) }));
      const on = (d: IsoDate, id: string): boolean => r.entries.some((e) => e.day === d && e.ref.kind === "food" && e.ref.foodId === id);
      return WEEK.slice(1).filter((d, i) => ["chicken", "tofu"].some((id) => on(d, id) && on(WEEK[i] as IsoDate, id))).length;
    };
    expect(repeats(1)).toBe(0);
    expect(repeats()).toBeGreaterThan(0);
  });
});

describe("why a day stays short of its limit", () => {
  const kcalShort = (r: FillLimitsResult): { total: number; goal: number } | undefined => r.days[0]?.short.find((s) => s.nutrient === "kcal");

  it("says the portions are at the top of their range when that is what keeps the day low", () => {
    const result = run(input({ days: [MONDAY], limits: { kcal: { min: 3500, max: 4000 } } }));
    const short = kcalShort(result);
    expect(short?.goal).toBe(3500);
    expect(short?.total).toBeLessThan(3500 * 0.9);
    expect(result.days[0]?.why.atMax.length).toBeGreaterThan(0);
    expect(result.days[0]?.why.cappedBy).toEqual([]);
  });

  it("says which maximum cut the portions, and is silent when the day got there", () => {
    const capped = run(input({ days: [MONDAY], limits: { kcal: { min: 2200, max: 2400 }, fat: { max: 20 } } }));
    expect(capped.days[0]?.why.cappedBy).toEqual(["fat"]);
    expect(kcalShort(capped)).toBeDefined();
    const reached = run(input({ days: [MONDAY], limits: { kcal: { max: 1900 } } }));
    expect(totalOn(reached.entries, MONDAY, "kcal")).toBeGreaterThanOrEqual(1900 * 0.9);
    expect(reached.days[0]?.short).toEqual([]);
    expect(reached.days[0]?.why).toEqual({ atMax: [], cappedBy: [], noCandidate: [] });
  });

  it("names the meals left empty because no food has the role they need", () => {
    const foods = new Map([...FOODS].filter(([id]) => PER[id]?.role !== "V" && PER[id]?.role !== "F"));
    const result = run(input({ foods, days: [MONDAY], slots: ["lunch"], limits: { kcal: { min: 2500, max: 3000 } } }));
    expect(result.days[0]?.why.noCandidate).toEqual([]);
    // A meal that stays empty: only vegetables fit the other meal, and none exists.
    const none = new Map([...FOODS].filter(([id]) => PER[id]?.role !== "R" && PER[id]?.role !== "S" && PER[id]?.role !== "D"));
    const snack = run(input({ foods: none, days: [MONDAY], slots: ["snack"], limits: { kcal: { min: 2500, max: 3000 } } }));
    expect(snack.days[0]?.empty).toEqual(["snack"]);
    expect(snack.days[0]?.why.noCandidate).toEqual([{ slot: "snack", roles: ["R", "S", "D"] }]);
  });

  it("lists the foods the athlete left out among the candidates", () => {
    const result = run(input({ days: [MONDAY], excludedFoods: ["chicken"], limits: { kcal: { max: 2400 } } }));
    expect(result.candidates.excluded).toContainEqual({ kind: "food", id: "chicken" });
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
const recipeSpecArb = fc.record({
  ingredients: fc.array(fc.tuple(fc.nat({ max: 8 }), fc.integer({ min: 20, max: 400 })), { minLength: 1, maxLength: 3 }),
  servings: fc.integer({ min: 1, max: 4 }),
  role: fc.option(roleArb, { nil: undefined }),
  portion: fc.option(fc.tuple(fc.integer({ min: 1, max: 6 }), fc.integer({ min: 0, max: 6 })), { nil: undefined }),
});
const caseArb = fc.record({
  library: libraryArb,
  recipes: fc.array(recipeSpecArb, { maxLength: 3 }),
  limits: limitsArb,
  seed: fc.integer({ min: 0, max: 1_000_000 }),
  existing: fc.integer({ min: 0, max: 3 }),
  shares: fc.option(fc.array(fc.integer({ min: 1, max: 60 }), { minLength: 4, maxLength: 4 }), { nil: undefined }),
  stock: fc.boolean(),
});

type Case = Readonly<{
  library: readonly Food[];
  recipes: readonly { ingredients: readonly (readonly [number, number])[]; servings: number; role: FoodRole | undefined; portion: readonly [number, number] | undefined }[];
  limits: Partial<Record<NutrientKey, NutrientTarget>>;
  seed: number;
  existing: number;
  shares: readonly number[] | undefined;
  /** Whether the first two foods of the library are at home (the filling then prefers them). */
  stock: boolean;
}>;

function caseInput(c: Case): FillLimitsInput {
  const foods = new Map(c.library.map((f) => [f.id, f]));
  const first = c.library[0] as Food;
  const plan = Array.from({ length: c.existing }, (_, i) => item(`e${i}`, addDays(MONDAY, i % 2), SLOTS[i] as string, first.id, 50 + 40 * i));
  const recipes = new Map(
    c.recipes.map((r, i): [string, Recipe] => {
      const picked = new Map(r.ingredients.map(([n, grams]) => [(c.library[n % c.library.length] as Food).id, grams]));
      return [
        `r${i}`,
        value(createRecipe({
          id: `r${i}`,
          name: `r${i}`,
          servings: r.servings,
          ingredients: [...picked].map(([foodId, grams]) => ({ foodId, quantity: qty(grams) })),
          ...(r.role === undefined ? {} : { role: r.role }),
          ...(r.portion === undefined ? {} : { portion: { min: r.portion[0] / 2, max: (r.portion[0] + r.portion[1]) / 2 } }),
        })),
      ];
    }),
  );
  const customShares = c.shares === undefined ? undefined : Object.fromEntries(SLOTS.map((slot, i) => [slot, c.shares?.[i] ?? 10]));
  const pantry = c.stock
    ? {
        today: MONDAY,
        specs: c.library.map((f) => ({ foodId: f.id, baseUnit: "g" as const })),
        movements: c.library.slice(0, 2).map((f, i) => ({ id: `s${String(i)}`, foodId: f.id, day: addDays(MONDAY, -1), kind: "purchase" as const, quantity: qty(2000) })),
      }
    : undefined;
  return {
    days: [MONDAY, addDays(MONDAY, 1)],
    slots: SLOTS,
    limits: c.limits,
    foods,
    recipes,
    plan,
    newIds: ids(300),
    seed: c.seed,
    ...(customShares === undefined ? {} : { customShares }),
    ...(pantry === undefined ? {} : { pantry }),
  };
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
          const before = totalOn(i.plan, d, key, i.foods, i.recipes);
          expect(totalOn(after, d, key, i.foods, i.recipes)).toBeLessThanOrEqual(before > max ? before : max);
        }
      }
    }), { seed: 20261111, numRuns: 150 });
    // The property is about real fillings, cut ones included, not about empty proposals.
    expect(filled).toBeGreaterThan(50);
    expect(trimmed).toBeGreaterThan(10);
  });

  it("keeps every portion inside the range of the food or the recipe (stated, or assumed from its role)", () => {
    let recipesPlanned = 0;
    fc.assert(fc.property(caseArb, (c) => {
      const i = caseInput(c);
      const result = fillTowardLimits(i);
      if (!result.ok) return;
      for (const e of result.value.entries) {
        if (e.ref.kind === "recipe") {
          recipesPlanned += 1;
          const recipe = i.recipes.get(e.ref.recipeId) as Recipe;
          const stated = recipe.portion ?? FILL_RECIPE_PORTION;
          // A role of its own, or (a whole meal) at least two roles among its ingredients.
          expect(recipe.role !== undefined || new Set(recipe.ingredients.flatMap((x) => { const r = i.foods.get(x.foodId)?.role; return r === null || r === undefined ? [] : [r]; })).size >= 2).toBe(true);
          expect(e.ref.servings).toBeGreaterThanOrEqual(stated.min);
          expect(e.ref.servings).toBeLessThanOrEqual(stated.max);
          expect((e.ref.servings * 2) % 1).toBe(0);
          continue;
        }
        if (e.ref.kind !== "food") throw new Error("only foods and recipes are planned");
        const food = i.foods.get(e.ref.foodId) as Food;
        expect(food.role).not.toBeNull();
        const range = food.portion === null ? FILL_ROLE_PORTIONS[food.role as FoodRole] : { min: food.portion.min.amount, max: food.portion.max.amount };
        expect(e.ref.quantity.amount).toBeGreaterThanOrEqual(range.min);
        expect(e.ref.quantity.amount).toBeLessThanOrEqual(range.max);
        expect(e.ref.quantity.amount % 5).toBe(0);
      }
    }), { seed: 20261112, numRuns: 150 });
    // The property is about recipes too: some were really planned.
    expect(recipesPlanned).toBeGreaterThan(5);
  });

  it("reports a day as short exactly when it ends more than the tolerance below its reach, and explains only then", () => {
    let shorts = 0;
    fc.assert(fc.property(caseArb, (c) => {
      const i = caseInput(c);
      const result = fillTowardLimits(i);
      if (!result.ok) return;
      const after = [...i.plan, ...result.value.entries];
      for (const day of result.value.days) {
        for (const s of day.short) {
          shorts += 1;
          expect(s.total).toBeLessThan(s.goal * (1 - FILL_SHORT_TOLERANCE));
          expect(totalOn(after, day.day, s.nutrient, i.foods, i.recipes)).toBeCloseTo(s.total, 6);
        }
        if (day.short.length === 0) expect(day.why).toEqual({ atMax: [], cappedBy: [], noCandidate: [] });
        for (const ref of day.why.atMax) expect(result.value.candidates.used).toContainEqual(expect.objectContaining(ref));
      }
    }), { seed: 20261115, numRuns: 120 });
    expect(shorts).toBeGreaterThan(20);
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
