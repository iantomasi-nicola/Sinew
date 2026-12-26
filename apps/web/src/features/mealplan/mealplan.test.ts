import { createFood, createMealLogEntry, createPlanItem, createRecipe, type Food, type MealLogEntry, type PlanItem, type Recipe } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { createMoney, createPrice } from "@sinew/domain";
import { day, must, qty, uuid } from "../../test-support/kitchen";
import { addItem, buildDay, buildWeek, weekGap, changesBetween, deltaList, mondayOf, removeItem, sameGap, sameMealYesterday, setRef, setLocked, setSkipped, slotsOf, usualNow, usualOffPlan, verdictOf, type Data } from "./mealplan";
import { perform, redoStep, undoStep, type PlanHistory } from "./planHistory";

/*
  Synthetic week. Expected numbers are worked out by hand:
    rice    350 kcal, 7 P, 78 C, 1 F per 100 g     200 g -> 700 kcal, 14 P, 156 C, 2 F
    chicken 120 kcal, 23 P, 0 C, 2.5 F per 100 g   150 g -> 180 kcal, 34.5 P, 0 C, 3.75 F
    mystery 100 kcal per 100 g, the macros unknown 100 g -> 100 kcal, macros unknown
  Monday lunch = rice + chicken = 880 kcal, 48.5 P, 156 C, 5.75 F. Monday dinner = mystery 100 g.
  Monday plan = 980 kcal; protein is known for 880 of 980 kcal -> coverage 0.898 (enough for a verdict) and partial.
*/
const food = (n: number, name: string, per100: Parameters<typeof createFood>[0]["per100"]): Food => must(createFood({ id: uuid(n), name, basis: "g", per100, source: "user" }));
const RICE = food(1, "Riso di prova", { kcal: 350, protein: 7, carbs: 78, fat: 1 });
const CHICKEN = food(2, "Pollo di prova", { kcal: 120, protein: 23, carbs: 0, fat: 2.5 });
const MYSTERY = food(3, "Misterioso di prova", { kcal: 100, protein: null, carbs: null, fat: null });
const BOWL: Recipe = must(createRecipe({ id: uuid(20), name: "Bowl di prova", servings: 2, ingredients: [{ foodId: RICE.id, quantity: qty(200, "g") }, { foodId: CHICKEN.id, quantity: qty(150, "g") }] }));
const MON = day("2026-11-02");
const TUE = day("2026-11-03");

const item = (n: number, d: typeof MON, slot: string, ref: PlanItem["ref"]): PlanItem => must(createPlanItem({ id: uuid(100 + n), day: d, slot, ref }));
const PLAN = [
  item(1, MON, "lunch", { kind: "food", foodId: RICE.id, quantity: qty(200, "g") }),
  item(2, MON, "lunch", { kind: "food", foodId: CHICKEN.id, quantity: qty(150, "g") }),
  item(3, MON, "dinner", { kind: "food", foodId: MYSTERY.id, quantity: qty(100, "g") }),
  item(4, TUE, "breakfast", { kind: "recipe", recipeId: BOWL.id, servings: 1 }),
];
const data = (over: Partial<Data> = {}): Data => ({
  foods: new Map([RICE, CHICKEN, MYSTERY].map((f) => [f.id, f])),
  recipes: new Map([[BOWL.id, BOWL]]),
  plan: PLAN,
  log: [],
  prices: new Map(),
  ...over,
});

describe("buildDay", () => {
  it("adds up kcal and macros per meal and per day, and keeps unknown apart from zero", () => {
    const model = buildDay(MON, data(), {});
    const lunch = model.slots.find((s) => s.slot === "lunch");
    expect(lunch?.totals.kcal).toEqual({ amount: 880, partial: false });
    expect(lunch?.totals.protein?.amount).toBeCloseTo(48.5, 6);
    expect(lunch?.totals.carbs).toEqual({ amount: 156, partial: false });
    expect(lunch?.totals.fat?.amount).toBeCloseTo(5.75, 6);
    expect(model.planned.kcal).toEqual({ amount: 980, partial: false });
    // The macros of the mystery food are unknown: the day total is a lower bound, not a complete number.
    expect(model.planned.protein?.partial).toBe(true);
    expect(model.planned.protein?.amount).toBeCloseTo(48.5, 6);
    // A meal with nothing planned has no figure (not 0 kcal).
    expect(model.slots.find((s) => s.slot === "breakfast")?.totals.kcal).toBeNull();
    expect(model.slots.find((s) => s.slot === "snack")?.lines).toEqual([]);
  });

  it("scales a recipe by the servings planned", () => {
    // 1 of 2 servings: half of 880 kcal.
    const model = buildDay(TUE, data(), {});
    expect(model.planned.kcal?.amount).toBeCloseTo(440, 6);
    expect(model.slots[0]?.lines[0]?.name).toBe("Bowl di prova");
    expect(model.slots[0]?.lines[0]?.kcal).toBeCloseTo(440, 6);
  });

  it("states how far the plan is from the limits, with the amount", () => {
    const model = buildDay(MON, data(), { kcal: { max: 900 }, protein: { min: 60 }, carbs: { max: 200 } });
    // 980 > 900 * 1.05 = 945: over by 80. Protein 48.5 < 60: under by 11.5. Carbs: unknown macros -> coverage 0.898 >= 0.8, 156 <= 200: ok.
    expect(model.deltas.kcal?.status).toBe("over");
    expect(model.deltas.kcal?.amount).toBeCloseTo(80, 6);
    expect(model.deltas.protein?.status).toBe("under");
    expect(model.deltas.protein?.amount).toBeCloseTo(-11.5, 6);
    expect(model.deltas.carbs?.status).toBe("ok");
    expect(model.deltas.fat).toBeUndefined();
  });

  it("gives no verdict when the data is too thin, and none for an empty day", () => {
    const thin = data({ plan: [item(5, MON, "dinner", { kind: "food", foodId: MYSTERY.id, quantity: qty(100, "g") }), item(6, MON, "lunch", { kind: "food", foodId: RICE.id, quantity: qty(10, "g") })] });
    // Protein is known only for 35 of 135 kcal: coverage 0.26 < 0.8.
    expect(buildDay(MON, thin, { protein: { min: 60 } }).deltas.protein).toEqual({ status: "unknown", amount: null, percent: null });
    expect(buildDay(day("2026-11-05"), data(), { kcal: { max: 100 } }).deltas).toEqual({});
  });

  it("shows what was eaten only when something was logged, and marks eaten items", () => {
    const log: MealLogEntry[] = [must(createMealLogEntry({ id: uuid(200), day: MON, slot: "lunch", ref: { kind: "food", foodId: RICE.id, quantity: qty(100, "g") }, plannedItemId: PLAN[0]?.id ?? "" }))];
    const model = buildDay(MON, data({ log }), {});
    expect(model.consumed?.kcal?.amount).toBeCloseTo(350, 6);
    expect(model.slots.find((s) => s.slot === "lunch")?.lines.map((l) => l.eaten)).toEqual([true, false]);
    expect(buildDay(TUE, data({ log }), {}).consumed).toBeNull();
  });

  it("states how far what was EATEN is from the limits, separately from the plan, with how much of the data is known", () => {
    const logOf = (n: number, foodId: string, grams: number): MealLogEntry => must(createMealLogEntry({ id: uuid(n), day: MON, slot: "lunch", ref: { kind: "food", foodId, quantity: qty(grams, "g") } }));
    // Rice 300 g eaten = 1050 kcal, 21 P. Limits: kcal max 900 (> 945 is over: +150), protein min 60 (21: -39), carbs max 300 (234: ok).
    const model = buildDay(MON, data({ log: [logOf(210, RICE.id, 300)] }), { kcal: { max: 900 }, protein: { min: 60 }, carbs: { max: 300 } });
    expect(model.eatenDeltas.kcal?.status).toBe("over");
    expect(model.eatenDeltas.kcal?.amount).toBeCloseTo(150, 6);
    expect(model.eatenDeltas.protein?.amount).toBeCloseTo(-39, 6);
    expect(model.eatenDeltas.carbs?.status).toBe("ok");
    // The plan keeps its own verdict: 980 kcal planned against a 900 maximum is +80.
    expect(model.deltas.kcal?.amount).toBeCloseTo(80, 6);
    expect(model.coverage.eaten.protein).toBe(1);
    // Nothing logged: no eaten verdict at all (not «0 eaten, under»).
    expect(buildDay(TUE, data({ log: [logOf(211, RICE.id, 300)] }), { kcal: { max: 900 } }).eatenDeltas).toEqual({});
    // Unknown is not zero: mystery 100 g + rice 10 g = 135 kcal; protein is known for 35 of them (0.259), too thin for a verdict.
    const thin = buildDay(MON, data({ log: [logOf(212, MYSTERY.id, 100), logOf(213, RICE.id, 10)] }), { protein: { min: 60 } });
    expect(thin.eatenDeltas.protein).toEqual({ status: "unknown", amount: null, percent: null });
    expect(thin.coverage.eaten.protein).toBeCloseTo(35 / 135, 6);
    // Free energy with no macros: the energy counts, the macros stay unknown.
    const free = must(createMealLogEntry({ id: uuid(214), day: MON, slot: "snack", free: { kcal: 640, protein: null, carbs: null, fat: null, source: "estimated" } }));
    const treat = buildDay(MON, data({ log: [free] }), { kcal: { max: 500 }, protein: { min: 60 } });
    expect(treat.eatenDeltas.kcal?.amount).toBeCloseTo(140, 6);
    expect(treat.eatenDeltas.protein?.status).toBe("unknown");
  });

  it("sets a broken line aside and still counts the others", () => {
    const broken = item(7, MON, "snack", { kind: "food", foodId: uuid(999), quantity: qty(50, "g") });
    const model = buildDay(MON, data({ plan: [...PLAN, broken] }), {});
    expect(model.problems.map((l) => [l.item.id, l.problem])).toEqual([[broken.id, "unknown-food"]]);
    expect(model.planned.kcal?.amount).toBe(980);
  });
});

describe("verdictOf and deltaList", () => {
  const d = (status: "over" | "under" | "ok" | "unknown", amount: number | null) => ({ status, amount, percent: null });
  it("puts over before under before unknown before ok, and says nothing when there is nothing to compare", () => {
    expect(verdictOf({})).toBeNull();
    expect(verdictOf({ kcal: d("ok", 0), protein: d("ok", 0) })).toBe("ok");
    expect(verdictOf({ kcal: d("ok", 0), protein: d("unknown", null) })).toBe("unknown");
    expect(verdictOf({ kcal: d("unknown", null), protein: d("under", -5) })).toBe("under");
    expect(verdictOf({ kcal: d("over", 10), protein: d("under", -5) })).toBe("over");
  });

  it("on a day that is not over, a minimum not reached is pending, never a failure; a maximum crossed is still over", () => {
    expect(deltaList({ protein: d("under", -5) }, true)[0]?.delta.status).toBe("pending");
    expect(deltaList({ protein: d("under", -5) }, false)[0]?.delta.status).toBe("under");
    expect(verdictOf({ protein: d("under", -5) }, true)).toBe("pending");
    expect(verdictOf({ kcal: d("over", 10), protein: d("under", -5) }, true)).toBe("over");
  });
});

describe("sameGap", () => {
  const d = (status: "over" | "under" | "ok" | "unknown", amount: number | null) => ({ status, amount, percent: null });
  it("is true only for the same limits with the same verdicts and amounts", () => {
    const plan = deltaList({ kcal: d("over", 80), protein: d("under", -6) });
    expect(sameGap(plan, deltaList({ kcal: d("over", 80), protein: d("under", -6) }))).toBe(true);
    expect(sameGap(plan, deltaList({ kcal: d("over", 81), protein: d("under", -6) }))).toBe(false);
    expect(sameGap(plan, deltaList({ kcal: d("over", 80) }))).toBe(false);
    // On an open day the same minimum reads «pending», which is not the plan's «under».
    expect(sameGap(plan, deltaList({ kcal: d("over", 80), protein: d("under", -6) }, true))).toBe(false);
    expect(sameGap(deltaList({ protein: d("unknown", null) }), deltaList({ protein: d("unknown", null) }))).toBe(true);
  });
});

describe("buildWeek", () => {
  it("covers Monday to Sunday with the same meals on every row", () => {
    const week = buildWeek(day("2026-11-04"), data({ plan: [...PLAN, item(8, day("2026-11-08"), "pre-bed", { kind: "food", foodId: RICE.id, quantity: qty(50, "g") })] }), {});
    expect(week.map((d) => d.day)).toEqual(["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"]);
    for (const d of week) expect(d.slots.map((s) => s.slot)).toEqual(["breakfast", "lunch", "dinner", "snack", "pre-bed"]);
    expect(week[6]?.planned.kcal?.amount).toBe(175);
  });
});

describe("weekGap: the seven days against seven times the limits (SNW-824)", () => {
  const LIMITS = { kcal: { min: 1500, max: 2000 }, carbs: { max: 300 } };

  it("compares the sum of the week with seven times each limit, counting the days with nothing planned as what they are: nothing", () => {
    const week = buildWeek(MON, data(), LIMITS);
    const gap = weekGap(week, LIMITS);
    // 980 (Mon) + 440 (Tue) = 1420 kcal against 7 * 1500 = 10500 at least: 9080 under.
    expect(gap?.deltas.kcal).toMatchObject({ status: "under", amount: -9080 });
    // Carbs: Monday 156 + Tuesday 78 = 234 against 7 * 300 = 2100 at most: inside.
    expect(gap?.deltas.carbs?.status).toBe("ok");
  });

  it("says over when the week is above seven times the maximum, with the sign and the number", () => {
    const heavy = [...PLAN, ...[2, 3, 4, 5, 6, 7].map((n) => item(20 + n, day(`2026-11-0${n + 1}` as string), "lunch", { kind: "food", foodId: RICE.id, quantity: qty(1000, "g") }))];
    const week = buildWeek(MON, data({ plan: heavy }), { kcal: { max: 1000 } });
    // 3500 kcal on each of Tue..Sun plus 980 + 440... the week is far above 7 * 1000.
    expect(weekGap(week, { kcal: { max: 1000 } })?.deltas.kcal?.status).toBe("over");
  });

  it("is unknown for a nutrient whose data is too incomplete, and absent without limits or without a meal", () => {
    expect(weekGap(buildWeek(MON, data(), {}), {})).toBeNull();
    expect(weekGap(buildWeek(MON, data({ plan: [] }), LIMITS), LIMITS)).toBeNull();
    const mystery = data({ plan: [item(9, MON, "dinner", { kind: "food", foodId: MYSTERY.id, quantity: qty(100, "g") })] });
    expect(weekGap(buildWeek(MON, mystery, { protein: { min: 50 } }), { protein: { min: 50 } })?.deltas.protein?.status).toBe("unknown");
  });
});

describe("mondayOf", () => {
  it("returns the Monday of the week, the day itself on a Monday, across a month and a year", () => {
    expect(mondayOf(day("2026-11-02"))).toBe("2026-11-02");
    expect(mondayOf(day("2026-11-08"))).toBe("2026-11-02");
    expect(mondayOf(day("2026-11-01"))).toBe("2026-10-26");
    expect(mondayOf(day("2027-01-01"))).toBe("2026-12-28");
  });
});

describe("slotsOf", () => {
  it("lists the usual meals first and any other label after them, once", () => {
    const extra = [item(9, MON, "brunch", PLAN[0]?.ref as PlanItem["ref"]), item(10, TUE, "brunch", PLAN[0]?.ref as PlanItem["ref"])];
    expect(slotsOf(extra)).toEqual(["breakfast", "lunch", "dinner", "snack", "brunch"]);
  });
});

describe("edits and history", () => {
  const ref = { kind: "food", foodId: RICE.id, quantity: qty(80, "g") } as const;

  it("adds, changes and removes an item without touching the input", () => {
    const added = must(addItem(PLAN, { id: uuid(300), day: TUE, slot: "snack", ref }));
    expect(added).toHaveLength(5);
    expect(PLAN).toHaveLength(4);
    expect(addItem(added, { id: uuid(300), day: TUE, slot: "snack", ref })).toEqual({ ok: false, error: "duplicate-id" });
    const changed = must(setRef(added, uuid(300), { ...ref, quantity: qty(120, "g") }));
    expect(changed.find((i) => i.id === uuid(300))?.ref).toEqual({ kind: "food", foodId: RICE.id, quantity: qty(120, "g") });
    expect(setRef(added, uuid(300), { ...ref, quantity: qty(0, "g") })).toEqual({ ok: false, error: "invalid-quantity" });
    expect(must(removeItem(changed, uuid(300)))).toHaveLength(4);
    expect(removeItem(changed, uuid(998))).toEqual({ ok: false, error: "unknown-item" });
  });

  it("reports only the items that differ", () => {
    const moved = PLAN.map((i, k) => (k === 0 ? { ...i, day: TUE } : i));
    const changes = changesBetween(PLAN, moved);
    expect(changes.put.map((i) => i.id)).toEqual([PLAN[0]?.id]);
    expect(changes.remove).toEqual([]);
    expect(changesBetween(PLAN, PLAN.slice(1)).remove).toEqual([PLAN[0]?.id]);
  });

  it("undoes and redoes a move of a day, again and again, writing only what that step changed", () => {
    const move = (items: readonly PlanItem[]) => ({ ok: true as const, value: items.map((i) => (i.day === MON ? { ...i, day: day("2026-11-08") } : i)) });
    const step = must(perform(null, PLAN, { kind: "move-day", from: MON, to: day("2026-11-08") }, move));
    expect(step.changes.put.map((i) => i.day)).toEqual(["2026-11-08", "2026-11-08", "2026-11-08"]);
    let history: PlanHistory = step.history;
    // Undo takes the three items back to Monday, and the Tuesday item is not part of it.
    for (let round = 0; round < 3; round += 1) {
      const back = undoStep(history);
      expect(back?.changes.put.map((i) => i.day)).toEqual([MON, MON, MON]);
      expect(back?.changes.put.map((i) => i.id)).toEqual([PLAN[0]?.id, PLAN[1]?.id, PLAN[2]?.id]);
      history = back?.history ?? history;
      expect(undoStep(history)).toBeNull();
      const forward = redoStep(history);
      expect(forward?.changes.put.map((i) => i.day)).toEqual(["2026-11-08", "2026-11-08", "2026-11-08"]);
      history = forward?.history ?? history;
      expect(redoStep(history)).toBeNull();
    }
  });

  it("a new action after an undo drops what could be redone, and a refusal changes nothing", () => {
    const first = must(perform(null, PLAN, { kind: "remove", name: "x" }, (items) => removeItem(items, PLAN[0]?.id ?? "")));
    const back = undoStep(first.history);
    const second = must(perform(back?.history ?? null, PLAN, { kind: "remove", name: "y" }, (items) => removeItem(items, PLAN[1]?.id ?? "")));
    expect(redoStep(second.history)).toBeNull();
    expect(perform(second.history, PLAN, { kind: "remove", name: "z" }, (items) => removeItem(items, uuid(998)))).toEqual({ ok: false, error: "unknown-item" });
  });
});

describe("suggestedQuantity and habitsOf", () => {
  it("suggests what was planned last, otherwise 100 of the basis", async () => {
    const { suggestedQuantity, habitsOf } = await import("./mealplan");
    expect(suggestedQuantity(RICE, PLAN)).toEqual(qty(200, "g"));
    expect(suggestedQuantity(RICE, [...PLAN, item(11, day("2026-11-09"), "lunch", { kind: "food", foodId: RICE.id, quantity: qty(90, "g") })])).toEqual(qty(90, "g"));
    expect(suggestedQuantity(must(createFood({ id: uuid(9), name: "Latte di prova", basis: "ml", per100: { kcal: 40 }, source: "user" })), PLAN)).toEqual(qty(100, "ml"));
    // What was eaten off the plan counts as well, and wins over the plan of the same or an earlier day.
    const ate = (n: number, d: typeof MON, grams: number): MealLogEntry => must(createMealLogEntry({ id: uuid(300 + n), day: d, slot: "snack", ref: { kind: "food", foodId: RICE.id, quantity: qty(grams, "g") } }));
    expect(suggestedQuantity(RICE, PLAN, [ate(1, day("2026-11-05"), 60)])).toEqual(qty(60, "g"));
    expect(suggestedQuantity(RICE, PLAN, [ate(2, MON, 75)])).toEqual(qty(75, "g"));
    expect(suggestedQuantity(RICE, [...PLAN, item(12, day("2026-11-09"), "lunch", { kind: "food", foodId: RICE.id, quantity: qty(90, "g") })], [ate(3, day("2026-11-05"), 60)])).toEqual(qty(90, "g"));
    // Rice is planned once, chicken once, the mystery food once; the recipe is not a food.
    expect([...habitsOf(PLAN, [])]).toEqual([[RICE.id, 1], [CHICKEN.id, 1], [MYSTERY.id, 1]]);
  });
});

describe("cost of the plan", () => {
  // Rice costs 2,00 EUR per kg; chicken and the mystery food have no price.
  const prices = new Map([[RICE.id, must(createPrice(must(createMoney(200, "EUR")), qty(1, "kg"), "user", MON, true))]]);

  it("prices what has a price, marks the rest as missing (a lower bound) and leaves unknown as null, never 0", () => {
    const model = buildDay(MON, data({ prices }), {});
    const lunch = model.slots.find((s) => s.slot === "lunch");
    // 200 g of rice = 0,40 EUR; the chicken has no price, so the lunch is «at least 0,40».
    expect(lunch?.cost).toMatchObject({ money: { minor: 40, currency: "EUR" }, partial: true });
    expect(model.slots.find((s) => s.slot === "dinner")?.cost).toBeNull();
    expect(model.cost).toMatchObject({ money: { minor: 40 }, partial: true });
    expect(model.slots.find((s) => s.slot === "lunch")?.lines.map((l) => l.cost?.money.minor ?? null)).toEqual([40, null]);
  });

  it("scales a recipe by its servings (1 of 2 servings of 200 g rice + 150 g chicken: 100 g of rice = 0,20 EUR)", () => {
    expect(buildDay(TUE, data({ prices }), {}).cost).toMatchObject({ money: { minor: 20 }, partial: true });
  });

  it("has no cost at all without prices, and on an empty day", () => {
    expect(buildDay(MON, data(), {}).cost).toBeNull();
    expect(buildDay(day("2026-11-06"), data({ prices }), {}).cost).toBeNull();
  });
});

describe("usualOffPlan: what was eaten off the plan, by meal, for one tap (SNW-640)", () => {
  const off = (n: number, d: typeof MON, slot: string, what: { ref?: PlanItem["ref"]; free?: { kcal: number; label?: string } }): MealLogEntry =>
    must(createMealLogEntry({ id: uuid(300 + n), day: d, slot, ...(what.ref === undefined ? {} : { ref: what.ref }), ...(what.free === undefined ? {} : { free: { ...what.free, protein: null, carbs: null, fat: null, source: "estimated" as const } }) }));
  const log = [
    off(1, day("2026-10-26"), "snack", { free: { kcal: 250, label: "Il solito spuntino" } }),
    off(2, day("2026-10-28"), "snack", { free: { kcal: 250, label: "Il solito spuntino" } }),
    off(3, day("2026-10-30"), "snack", { ref: { kind: "food", foodId: RICE.id, quantity: qty(40, "g") } }),
    off(4, day("2026-10-31"), "snack", { ref: { kind: "food", foodId: RICE.id, quantity: qty(60, "g") } }),
    off(5, day("2026-10-31"), "lunch", { ref: { kind: "food", foodId: CHICKEN.id, quantity: qty(100, "g") } }),
    // Eaten from the plan: not «off plan».
    must(createMealLogEntry({ id: uuid(399), day: day("2026-10-31"), slot: "snack", ref: { kind: "food", foodId: MYSTERY.id, quantity: qty(50, "g") }, plannedItemId: uuid(101) })),
  ];

  it("lists the usual things of that meal, the most frequent first, each in the amount eaten last", () => {
    const usual = usualOffPlan(log, "snack", data());
    expect(usual.map((u) => u.count)).toEqual([2, 2]);
    const rice = usual.find((u) => u.meal.kind === "ref");
    expect(rice?.meal).toEqual({ kind: "ref", ref: { kind: "food", foodId: RICE.id, quantity: qty(60, "g") } });
    // Same count: the one eaten last comes first.
    expect(usual[0]?.meal.kind).toBe("ref");
    const free = usual.find((u) => u.meal.kind === "free");
    expect(free?.label).toBe("Il solito spuntino");
  });

  it("does not offer another meal's things, things eaten from the plan, or foods that are gone", () => {
    expect(usualOffPlan(log, "snack", data()).some((u) => u.meal.kind === "ref" && u.meal.ref.kind === "food" && u.meal.ref.foodId === CHICKEN.id)).toBe(false);
    expect(usualOffPlan(log, "snack", data()).some((u) => u.meal.kind === "ref" && u.meal.ref.kind === "food" && u.meal.ref.foodId === MYSTERY.id)).toBe(false);
    expect(usualOffPlan(log, "snack", data({ foods: new Map() })).map((u) => u.meal.kind)).toEqual(["free"]);
  });

  it("adds the favourite foods after the usual ones, and limits the list", () => {
    const marks = { favouriteFoods: new Set([CHICKEN.id]), favouriteRecipes: new Set<string>(), excludedFoods: new Set<string>(), excludedRecipes: new Set<string>() };
    const usual = usualOffPlan(log, "snack", data({ marks }));
    expect(usual.map((u) => u.favourite)).toEqual([false, false, true]);
    expect(usualOffPlan(log, "snack", data({ marks }), 2)).toHaveLength(2);
  });
});

describe("a skipped entry (Q1 a)", () => {
  const skipDinner = (): readonly PlanItem[] => must(setSkipped(PLAN, uuid(103), true));

  it("stays in the day, said in words, and leaves the totals, the gap and the count of planned", () => {
    const model = buildDay(MON, data({ plan: skipDinner() }), { kcal: { max: 900 } });
    const dinner = model.slots.find((s) => s.slot === "dinner");
    expect(dinner?.lines.map((l) => [l.name, l.skipped])).toEqual([["Misterioso di prova", true]]);
    // The line keeps its own kcal (what it would have been), the meal and the day do not count it.
    expect(dinner?.lines[0]?.kcal).toBe(100);
    expect(dinner?.totals.kcal).toBeNull();
    expect(model.planned.kcal).toEqual({ amount: 880, partial: false });
    expect(model.deltas.kcal?.status).toBe("ok");
    expect([model.items, model.active]).toEqual([3, 2]);
  });

  it("a day whose entries are all skipped has no plan figure (null, not 0) and no treat", () => {
    const all = PLAN.filter((i) => i.day === MON).reduce<readonly PlanItem[]>((plan, i) => must(setSkipped(plan, i.id, true)), PLAN);
    const model = buildDay(MON, data({ plan: all }), { kcal: { max: 900 } });
    expect(model.planned.kcal).toBeNull();
    expect(model.deltas).toEqual({});
    expect(model.active).toBe(0);
  });

  it("does not make the week «unknown»: a day of only skipped entries adds nothing, as an empty day", () => {
    const all = PLAN.filter((i) => i.day === TUE).reduce<readonly PlanItem[]>((plan, i) => must(setSkipped(plan, i.id, true)), PLAN);
    const gap = weekGap(buildWeek(MON, data({ plan: all }), { kcal: { max: 900 } }), { kcal: { max: 900 } });
    expect(gap?.coverage.kcal).toBe(1);
  });

  it("puts back with no trace of the flag, and locking keeps it", () => {
    const skipped = skipDinner();
    const back = must(setSkipped(skipped, uuid(103), false));
    expect(back.find((i) => i.id === uuid(103))).toEqual(PLAN[2]);
    expect("skipped" in (back.find((i) => i.id === uuid(103)) ?? {})).toBe(false);
    const locked = must(setLocked(skipped, uuid(103), true));
    expect(locked.find((i) => i.id === uuid(103))).toMatchObject({ locked: true, skipped: true });
    const unlocked = must(setLocked(locked, uuid(103), false));
    expect(unlocked.find((i) => i.id === uuid(103))).toMatchObject({ skipped: true });
    expect(setSkipped(PLAN, "nope", true).ok).toBe(false);
  });

  it("is a change that the history can see (undo puts it back)", () => {
    expect(changesBetween(PLAN, skipDinner()).put).toHaveLength(1);
  });
});

describe("usualNow: what is usually eaten around this hour (D3)", () => {
  const eat = (n: number, d: string, slot: string, foodId: string, grams: number): MealLogEntry =>
    must(createMealLogEntry({ id: uuid(500 + n), day: day(d), slot, ref: { kind: "food", foodId, quantity: qty(grams, "g") } }));
  const TODAY = day("2026-11-10");
  const log = [
    eat(1, "2026-11-05", "breakfast", RICE.id, 40),
    eat(2, "2026-11-06", "breakfast", RICE.id, 60),
    eat(3, "2026-11-07", "breakfast", RICE.id, 60),
    eat(4, "2026-11-07", "breakfast", CHICKEN.id, 100),
    eat(5, "2026-11-09", "lunch", CHICKEN.id, 100),
  ];
  const at = (h: number, m = 0): number => h * 60 + m;

  it("proposes the most eaten food of the meals the hour touches, in the usual amount, with how many times", () => {
    const usual = usualNow(log, data(), TODAY, at(8));
    expect(usual).toEqual({ meal: { kind: "ref", ref: { kind: "food", foodId: RICE.id, quantity: qty(60, "g") } }, name: "Riso di prova", count: 3 });
  });
  it("proposes nothing below three times, or when the food is gone, and only looks at the last 60 days", () => {
    expect(usualNow(log, data(), TODAY, at(13))).toBeNull();
    expect(usualNow(log, data({ foods: new Map() }), TODAY, at(8))).toBeNull();
    expect(usualNow(log, data(), day("2027-02-01"), at(8))).toBeNull();
  });
});

describe("sameMealYesterday: «as yesterday» for a meal", () => {
  const eat = (n: number, d: string, slot: string, ref: PlanItem["ref"]): MealLogEntry => must(createMealLogEntry({ id: uuid(600 + n), day: day(d), slot, ref }));
  const log = [
    eat(1, "2026-11-09", "breakfast", { kind: "food", foodId: RICE.id, quantity: qty(60, "g") }),
    eat(2, "2026-11-09", "breakfast", { kind: "food", foodId: CHICKEN.id, quantity: qty(100, "g") }),
    eat(3, "2026-11-09", "lunch", { kind: "food", foodId: CHICKEN.id, quantity: qty(100, "g") }),
    eat(4, "2026-11-08", "breakfast", { kind: "food", foodId: MYSTERY.id, quantity: qty(10, "g") }),
    must(createMealLogEntry({ id: uuid(699), day: day("2026-11-09"), slot: "breakfast", free: { kcal: 90, label: "Caffè", protein: null, carbs: null, fat: null, source: "estimated" } })),
  ];
  it("gives what was eaten the day before in that meal, in the amounts eaten, free energy included", () => {
    const meals = sameMealYesterday(log, data(), day("2026-11-10"), "breakfast");
    expect(meals.map((m) => m.label)).toEqual(["Riso di prova", "Pollo di prova", "Caffè"]);
    expect(meals[0]).toMatchObject({ kind: "ref", ref: { quantity: qty(60, "g") } });
  });
  it("is empty when nothing was eaten then, and leaves out a food that is gone", () => {
    expect(sameMealYesterday(log, data(), day("2026-11-10"), "dinner")).toEqual([]);
    expect(sameMealYesterday(log, data({ foods: new Map() }), day("2026-11-10"), "breakfast").map((m) => m.label)).toEqual(["Caffè"]);
  });
});
