import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  addDays,
  adherence,
  createActivity,
  createFood,
  createMealLogEntry,
  createPlanItem,
  createRecipe,
  createWeighIn,
  dayTotals,
  dietReport,
  findDuplicates,
  habitFrequencies,
  icuKey,
  importOffProduct,
  movingAverage,
  oneSourcePerSession,
  purchaseMovement,
  recipeCost,
  recipeNutrients,
  reversalMovement,
  shoppingTotal,
  stockLevel,
  targetDeltas,
  weeklyChange,
  weeklyVolume,
  weightSeries,
  type Food,
  type IsoDate,
  type MealLogEntry,
  type ShoppingList,
  type ShoppingRow,
  type StockMovement,
  stockSpecOf,
} from "@sinew/domain";
import { exportBackup, restoreBackup } from "./backup";
import { removeRecord, seedClock } from "./context";
import { foodToData, movementToData, planItemToData, recipeToData } from "./domain-records";
import { ingestRemote } from "./ingest";
import { icuRecordId, icuToRecords, type IcuRecords } from "./icu-records";
import { openIndexedDbStore } from "./idb-store";
import { createMemoryStore } from "./memory-store";
import { parseOffProduct } from "./off-records";
import type { LocalStore } from "./store";
import { makeContext, stamp, uuid, type TestContext } from "./test-support/fixtures";
import {
  byId,
  consumptionFor,
  derivedId,
  FLOW_NOW,
  flowPantry,
  flowPlan,
  flowPrices,
  ID,
  loadWorld,
  must,
  OFF_PASTA_ANSWER,
  put,
  qty,
  shoppingFor,
  USER_FOODS,
  WEEK,
  type World,
} from "./test-support/v05-flow";
import { ALL_DOMAIN_COLLECTION_SCHEMAS, mealLogToData, weighInToData } from "./training-records";

/**
 * SNW-284 without the interface: Open Food Facts → Foods → Recipe → meal plan → Pantry → shopping list → purchase and
 * undo → what was eaten → check-in and intervals.icu → Progress, on the domain and the data layer only.
 *
 * Every step goes through the `*ToData` / `*FromData` bridges and the store (`putRecord`, `ingestRemote`), and the numbers
 * are worked out by hand in the comments: the expected values are literals, never the output of the function under test.
 * A "reload" is a new context over the same store. The network is replaced by a spy that fails the test if it is touched.
 */

const sortById = <T extends { readonly id: string }>(items: readonly T[]): T[] => [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
const near = (actual: number | null | undefined, expected: number): void => {
  expect(actual).not.toBeNull();
  expect(actual).toBeCloseTo(expected, 6);
};
const rowOf = (list: ShoppingList, foodId: string): ShoppingRow => {
  const row = list.rows.find((r) => r.foodId === foodId);
  if (row === undefined) throw new Error(`no shopping row for ${foodId}`);
  return row;
};

/** One way of keeping the data. `open` can be called again: that is a reload of the app. */
interface Backing {
  readonly name: string;
  fresh(): { open(): Promise<LocalStore> };
}
let databases = 0;
const BACKINGS: readonly Backing[] = [
  {
    name: "memory store",
    fresh() {
      const store = createMemoryStore();
      return { open: async () => store };
    },
  },
  {
    name: "IndexedDB",
    fresh() {
      const name = `sinew-flow-${databases++}`;
      return { open: () => openIndexedDbStore(name) };
    },
  },
];

async function session(open: () => Promise<LocalStore>, node = "dev-a"): Promise<TestContext> {
  const ctx = makeContext(await open(), { node, schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
  ctx.setNow(FLOW_NOW);
  await seedClock(ctx);
  return ctx;
}

const networkSpy = vi.fn(() => Promise.reject(new Error("the flow must not use the network")));
beforeAll(() => {
  globalThis.indexedDB = new IDBFactory();
  vi.stubGlobal("fetch", networkSpy);
});
afterAll(() => {
  expect(networkSpy).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

// ------------------------------------------------------------------------------------------------ the chain

describe.each(BACKINGS)("V0.5 flow on $name", (backing) => {
  const where = backing.fresh();
  let ctx: TestContext;
  let baselineWorld: World;
  let baseline: ShoppingList;
  const prices = flowPrices();
  const today = WEEK.mon;
  const until = WEEK.sun;
  const list = async (from: IsoDate = today): Promise<ShoppingList> => shoppingFor(await loadWorld(ctx.store), prices, from, until);
  const reload = async (): Promise<void> => {
    ctx = await session(where.open);
  };
  const moveClock = (seconds: number): void => ctx.setNow(ctx.now() + seconds * 1000);

  beforeAll(async () => {
    ctx = await session(where.open);
  });

  it("1. Open Food Facts product → Foods: values kept, unknown stays unknown, derived values declared", async () => {
    const parsed = must(parseOffProduct(OFF_PASTA_ANSWER));
    const imported = must(importOffProduct(parsed, ID.pasta));
    // Nothing exists yet, so nothing is a duplicate.
    expect(findDuplicates(imported.food, [])).toEqual([]);

    const food = imported.food;
    expect(food).toMatchObject({ id: ID.pasta, name: "Pasta di prova", brand: "Acme", basis: "g", barcode: "8000000000019", source: "open-food-facts", confirmed: true });
    // Per 100 g as OFF states them ("12,5" and "70,5" with a comma); salt = sodium 0.004 g x 2.5 = 0.01 g, said to be derived.
    expect(food.per100).toEqual({ kcal: 350, protein: 12.5, carbs: 70.5, fat: 2, fibre: null, sugars: 3.5, saturated: null, salt: 0.01 });
    expect(imported.derived).toEqual(["salt-from-sodium"]);
    expect(food.packSize).toMatchObject({ amount: 500, unit: "g" });
    expect(imported.servingSize).toMatchObject({ amount: 80, unit: "g" });

    await put(ctx, "foods", food.id, foodToData(food));
    for (const input of USER_FOODS) {
      const made = must(createFood(input));
      await put(ctx, "foods", made.id, foodToData(made));
    }

    const stored = (await loadWorld(ctx.store)).foods;
    expect(stored).toHaveLength(5);
    expect(byId(stored).get(ID.pasta)).toEqual(food);
    // null is not 0: fibre of pasta is unknown, fibre of eggs is a measured zero, and both survive the bridge.
    expect(byId(stored).get(ID.pasta)?.per100.fibre).toBeNull();
    expect(byId(stored).get(ID.eggs)?.per100.fibre).toBe(0);
    expect(byId(stored).get(ID.sauce)?.packSize).toMatchObject({ amount: 400, unit: "g" });
    expect(byId(stored).get(ID.milk)?.packSize).toMatchObject({ amount: 1, unit: "l" });
  });

  it("2. Recipe: nutrients and cost worked out by hand, null stays null", async () => {
    const recipe = must(createRecipe({
      id: ID.recipe,
      name: "Pasta al pomodoro",
      servings: 2,
      ingredients: [{ foodId: ID.pasta, quantity: qty(160, "g") }, { foodId: ID.sauce, quantity: qty(200, "g") }],
      method: "Cuocere la pasta, scaldare il sugo.",
      timeMinutes: 15,
    }));
    await put(ctx, "recipes", recipe.id, recipeToData(recipe));
    const world = await loadWorld(ctx.store);
    expect(world.recipes).toEqual([recipe]);

    const foods = byId(world.foods);
    const n = must(recipeNutrients(recipe, foods));
    // pasta 160 g = 1.6 x per100; sauce 200 g = 2 x per100.
    near(n.total.kcal.total, 1.6 * 350 + 2 * 30); // 620
    near(n.perServing.kcal.total, 310);
    near(n.total.protein.total, 1.6 * 12.5 + 2 * 1.5); // 23
    near(n.total.carbs.total, 1.6 * 70.5 + 2 * 5); // 122.8
    near(n.total.fat.total, 1.6 * 2 + 2 * 0.2); // 3.6
    near(n.total.sugars.total, 1.6 * 3.5 + 2 * 4); // 13.6
    near(n.total.salt.total, 1.6 * 0.01 + 2 * 0.6); // 1.216
    // Neither ingredient states fibre or saturated fat: nothing is known, and the total is not passed off as a zero.
    expect(n.total.fibre.coverage).toBe(0);
    expect(n.total.saturated.coverage).toBe(0);
    expect(n.total.kcal.coverage).toBe(1);

    // pasta 0.16 kg x 2.40 EUR/kg = 38.4 -> 38 cents; sauce 0.5 pack x 1.50 EUR = 75 cents.
    const cost = must(recipeCost(recipe, foods, prices));
    expect(cost.cost?.money).toMatchObject({ minor: 113, currency: "EUR" });
    expect(cost.partial).toBe(false);
  });

  it("3. Meal plan: plan_items survive the bridge and give the day's totals", async () => {
    for (const item of flowPlan()) await put(ctx, "plan_items", item.id, planItemToData(item));
    const world = await loadWorld(ctx.store);
    expect(sortById(world.plan)).toEqual(sortById(flowPlan()));

    const foods = byId(world.foods);
    const recipes = byId(world.recipes);
    // Monday: 2 eggs = 120 g -> 1.2 x per100; recipe for 2 servings = the whole recipe (620 kcal, 23 g protein).
    const monday = must(dayTotals(world.plan, WEEK.mon, foods, recipes, prices));
    expect(monday.items).toBe(2);
    near(monday.nutrients.kcal.total, 1.2 * 143 + 620); // 791.6
    near(monday.nutrients.protein.total, 1.2 * 12.6 + 23); // 38.12
    // Fibre: eggs say 0, the recipe does not know: coverage is the energy share of the part that knows, eggs 171.6 / 791.6.
    near(monday.nutrients.fibre.coverage, 171.6 / 791.6);
    // Cost: 2 eggs x 30 + recipe 113 = 173 cents, all prices known.
    expect(monday.cost?.money.minor).toBe(173);
    expect(monday.partialCost).toBe(false);
    // Wednesday has oil, which has no price: the cost is a lower bound and says so.
    const wednesday = must(dayTotals(world.plan, WEEK.wed, foods, recipes, prices));
    expect(wednesday.partialCost).toBe(true);
    expect(wednesday.cost?.money.minor).toBe(57); // 1 serving = 113 / 2 = 56.5 -> 57
  });

  it("4. Pantry: real stock as corrections, in the unit they were entered", async () => {
    for (const m of flowPantry()) await put(ctx, "stock_movements", m.id, movementToData(m));
    const world = await loadWorld(ctx.store);
    expect(sortById(world.movements)).toEqual(sortById(flowPantry()));
    // Milk was entered as 0.5 l and is kept as 0.5 l, not silently turned into ml.
    expect((await ctx.store.get({ collection: "stock_movements", id: ID.stockMilk }))?.data).toMatchObject({ quantity: { amount: 0.5, unit: "l" }, kind: "correction-add" });
    const specs = (id: string, baseUnit: "g" | "ml", conversions?: Parameters<typeof stockLevel>[1]["conversions"]) => ({ foodId: id, baseUnit, ...(conversions === undefined ? {} : { conversions }) });
    expect(must(stockLevel(world.movements, specs(ID.pasta, "g"))).available).toMatchObject({ amount: 100, unit: "g" });
    expect(must(stockLevel(world.movements, specs(ID.milk, "ml"))).available).toMatchObject({ amount: 500, unit: "ml" }); // 0.5 l x 1000
  });

  it("5. Shopping list: subtracts the pantry, rounds to packs, prices the packs, lists what has no price", async () => {
    baselineWorld = await loadWorld(ctx.store);
    baseline = await list();

    expect(baseline.rows.map((r) => r.foodId)).toEqual([ID.pasta, ID.sauce, ID.eggs, ID.oil]);

    // Pasta: Monday 160 g (recipe) + Wednesday 80 g (half the recipe) = 240 g; home 100 g covers Monday's first 100 g;
    // to buy 60 + 80 = 140 g -> 1 pack of 500 g, 360 g left over; 0.5 kg x 2.40 EUR = 120 cents.
    const pasta = rowOf(baseline, ID.pasta);
    expect([pasta.needed, pasta.covered, pasta.toBuy]).toMatchObject([{ amount: 240, unit: "g" }, { amount: 100, unit: "g" }, { amount: 140, unit: "g" }]);
    expect(pasta.firstShortfall).toBe(WEEK.mon);
    expect(pasta.purchase).toMatchObject({ packs: 1, quantity: { amount: 500, unit: "g" }, leftover: { amount: 360, unit: "g" } });
    expect(pasta.cost).toMatchObject({ money: { minor: 120, currency: "EUR" }, estimated: false });

    // Sauce: 200 + 100 = 300 g, nothing at home -> 1 pack of 400 g (100 g left); price per pack 1.50 EUR.
    const sauce = rowOf(baseline, ID.sauce);
    expect([sauce.needed.amount, sauce.covered.amount, sauce.toBuy.amount]).toEqual([300, 0, 300]);
    expect(sauce.purchase).toMatchObject({ packs: 1, quantity: { amount: 400, unit: "g" }, leftover: { amount: 100, unit: "g" } });
    expect(sauce.cost?.money.minor).toBe(150);

    // Eggs: Monday 2 pieces + Tuesday 3 pieces at 60 g = 120 + 180 = 300 g; home 2 pieces = 120 g covers Monday;
    // to buy 180 g -> 1 pack of 360 g (6 eggs), 180 g left over; priced per piece: 6 x 30 = 180 cents.
    const eggs = rowOf(baseline, ID.eggs);
    expect([eggs.needed.amount, eggs.covered.amount, eggs.toBuy.amount]).toEqual([300, 120, 180]);
    expect(eggs.firstShortfall).toBe(WEEK.tue);
    expect(eggs.purchase).toMatchObject({ packs: 1, quantity: { amount: 360, unit: "g" }, leftover: { amount: 180, unit: "g" } });
    expect(eggs.cost?.money.minor).toBe(180);

    // Oil: 10 ml -> 1 pack of 500 ml (490 ml left over). No price: the cost is unknown (null), not free.
    const oil = rowOf(baseline, ID.oil);
    expect(oil.toBuy).toMatchObject({ amount: 10, unit: "ml" });
    expect(oil.purchase).toMatchObject({ packs: 1, quantity: { amount: 500, unit: "ml" }, leftover: { amount: 490, unit: "ml" } });
    expect(oil.cost).toBeNull();
    expect(baseline.missingPrice).toEqual([ID.oil]);

    // Milk: 250 ml planned, 500 ml at home -> not in the list, shown as covered by home.
    expect(baseline.coveredByHome).toEqual([{ foodId: ID.milk, needed: qty(250, "ml"), covered: qty(250, "ml"), firstShortfall: null, fullyCovered: true }]);

    // 120 + 150 + 180 = 450 cents, and a lower bound because the oil has no price.
    const total = must(shoppingTotal(baseline, "EUR"));
    expect(total.cost.money.minor).toBe(450);
    expect(total.partial).toBe(true);
    expect(total.missingPrice).toEqual([ID.oil]);
    // The list is a view: reading it again changes nothing.
    expect(await list()).toEqual(baseline);
  });

  it("6. Reload: a new context over the same store gives the same data and the same list", async () => {
    await reload();
    const world = await loadWorld(ctx.store);
    expect(world).toEqual(baselineWorld);
    expect(await list()).toEqual(baseline);
  });

  it("7. Tick a purchase: the pantry grows and the row leaves the list; ticking twice does not buy twice", async () => {
    const pasta = rowOf(baseline, ID.pasta);
    const paid = pasta.cost?.money;
    const purchase = must(purchaseMovement(uuid(50), pasta, pasta.purchase.quantity, WEEK.mon, paid));
    await put(ctx, "stock_movements", purchase.id, movementToData(purchase));
    await put(ctx, "stock_movements", purchase.id, movementToData(purchase)); // a retried tick: same id, same record

    const world = await loadWorld(ctx.store);
    expect(world.movements.filter((m) => m.kind === "purchase")).toHaveLength(1);
    expect(must(stockLevel(world.movements, { foodId: ID.pasta, baseUnit: "g" })).available.amount).toBe(600); // 100 + 500
    const after = await list();
    expect(after.rows.map((r) => r.foodId)).toEqual([ID.sauce, ID.eggs, ID.oil]);
    expect(after.coveredByHome.find((c) => c.foodId === ID.pasta)).toMatchObject({ needed: { amount: 240 }, covered: { amount: 240 }, fullyCovered: true });
    expect(must(shoppingTotal(after, "EUR")).cost.money.minor).toBe(330); // 150 + 180
    // What was paid is kept with the movement, in cents with its currency.
    expect((await ctx.store.get({ collection: "stock_movements", id: purchase.id }))?.data).toMatchObject({ paid: { minor: 120, currency: "EUR" } });
  });

  it("8. Undo the tick: the list is exactly the one from before; undoing twice (two devices) is still one undo", async () => {
    moveClock(60);
    const undo = reversalMovement(derivedId(`undo:${uuid(50)}`), ID.pasta, WEEK.mon, uuid(50));
    await put(ctx, "stock_movements", undo.id, movementToData(undo));
    await put(ctx, "stock_movements", undo.id, movementToData(undo)); // the second device taps undo too: same derived id
    const world = await loadWorld(ctx.store);
    expect(world.movements.filter((m) => m.kind === "reversal")).toHaveLength(1);
    expect(must(stockLevel(world.movements, { foodId: ID.pasta, baseUnit: "g" })).available.amount).toBe(100);
    expect(await list()).toEqual(baseline);
    // The purchase is not erased: the ledger keeps both lines.
    expect(world.movements).toHaveLength(5);
  });

  it("9. Buy everything on the list: the list shrinks to what has no price; spent money equals the list's cost", async () => {
    moveClock(60);
    const before = await list();
    const bought: StockMovement[] = [];
    for (const [i, foodId] of [ID.pasta, ID.sauce, ID.eggs].entries()) {
      const row = rowOf(before, foodId);
      const m = must(purchaseMovement(uuid(52 + i), row, row.purchase.quantity, WEEK.mon, row.cost?.money));
      bought.push(m);
      await put(ctx, "stock_movements", m.id, movementToData(m));
    }
    const world = await loadWorld(ctx.store);
    const paid = world.movements.flatMap((m) => (m.kind === "purchase" && m.paid !== undefined && m.id !== uuid(50) ? [m.paid.minor] : []));
    expect(paid.reduce((s, c) => s + c, 0)).toBe(450); // 120 + 150 + 180
    expect(bought.map((m) => (m.kind === "reversal" ? null : m.quantity))).toEqual([qty(500, "g"), qty(400, "g"), qty(360, "g")]);
    const after = await list();
    expect(after.rows.map((r) => r.foodId)).toEqual([ID.oil]);
    expect(after.missingPrice).toEqual([ID.oil]);
    const total = must(shoppingTotal(after, "EUR"));
    expect([total.cost.money.minor, total.partial]).toEqual([0, true]); // nothing priced left: a lower bound, never "free"
  });

  it("10. Eat: the log is the consumption, stock goes down by what was really eaten, and the plan stops reserving it", async () => {
    moveClock(3600);
    const lunch = must(createMealLogEntry({ id: ID.logMonLunch, day: WEEK.mon, slot: "lunch", ref: { kind: "recipe", recipeId: ID.recipe, servings: 2 }, plannedItemId: ID.monLunch }));
    // Planned 2 eggs, ate 3: the log says what really happened.
    const breakfast = must(createMealLogEntry({ id: ID.logMonBreakfast, day: WEEK.mon, slot: "breakfast", ref: { kind: "food", foodId: ID.eggs, quantity: qty(3, "piece") }, plannedItemId: ID.monBreakfast }));
    const world = await loadWorld(ctx.store);

    // The log entry is written first; a crash here leaves the plan fulfilled but the stock not yet lowered.
    await put(ctx, "meal_log", lunch.id, mealLogToData(lunch));
    await put(ctx, "meal_log", breakfast.id, mealLogToData(breakfast));
    await reload();
    expect(must(stockLevel((await loadWorld(ctx.store)).movements, { foodId: ID.pasta, baseUnit: "g" })).available.amount).toBe(600);

    // Reconcile after the restart: every log entry gets its consumption movements, with ids derived from the entry.
    const reconcile = async (): Promise<void> => {
      const now = await loadWorld(ctx.store);
      for (const entry of now.log) for (const m of consumptionFor(entry, byId(now.recipes))) await put(ctx, "stock_movements", m.id, movementToData(m));
    };
    await reconcile();
    const movementsAfterFirst = (await ctx.store.list("stock_movements")).length;
    await reconcile(); // doing it again writes the same records
    expect((await ctx.store.list("stock_movements")).length).toBe(movementsAfterFirst);
    expect(movementsAfterFirst).toBe(world.movements.length + 3 + 1 /* lunch: 2 ingredients, breakfast: 1 */ - 1);

    const now = await loadWorld(ctx.store);
    const level = (food: Food) => must(stockLevel(now.movements, stockSpecOf(food)));
    const food = (id: string): Food => {
      const found = byId(now.foods).get(id);
      if (found === undefined) throw new Error(`no food ${id}`);
      return found;
    };
    expect(level(food(ID.pasta)).available.amount).toBe(440); // 100 + 500 - 160
    expect(level(food(ID.sauce)).available.amount).toBe(200); // 400 - 200
    // Eggs: 120 g at home + 360 bought = 480 g; ate 3 pieces = 180 g -> 300 g. Nothing eaten beyond the stock.
    const eggs = level(food(ID.eggs));
    expect(eggs.available.amount).toBe(300);
    expect(eggs.unaccounted.amount).toBe(0);

    // The two eaten items no longer reserve stock: eggs planned for the rest of the week are only Tuesday's 3 pieces = 180 g.
    const afterEating = await list();
    expect(afterEating.coveredByHome.find((c) => c.foodId === ID.eggs)).toMatchObject({ needed: { amount: 180 }, covered: { amount: 180 }, fullyCovered: true });
    expect(afterEating.coveredByHome.find((c) => c.foodId === ID.pasta)).toMatchObject({ needed: { amount: 80 }, covered: { amount: 80 } });
    expect(afterEating.rows.map((r) => r.foodId)).toEqual([ID.oil]);
  });

  it("11. Tuesday is eaten too; the list for Tuesday onwards still adds up", async () => {
    moveClock(86_400);
    const entries: MealLogEntry[] = [
      must(createMealLogEntry({ id: ID.logTueBreakfast, day: WEEK.tue, slot: "breakfast", ref: { kind: "food", foodId: ID.eggs, quantity: qty(3, "piece") }, plannedItemId: ID.tueBreakfast })),
      must(createMealLogEntry({ id: ID.logTueSnack, day: WEEK.tue, slot: "snack", ref: { kind: "food", foodId: ID.milk, quantity: qty(250, "ml") }, plannedItemId: ID.tueSnack })),
    ];
    for (const e of entries) await put(ctx, "meal_log", e.id, mealLogToData(e));
    const world = await loadWorld(ctx.store);
    for (const e of entries) for (const m of consumptionFor(e, byId(world.recipes))) await put(ctx, "stock_movements", m.id, movementToData(m));

    const tuesdayList = await list(WEEK.tue);
    // Milk 500 - 250 = 250 ml left and nothing planned any more; eggs 300 - 180 = 120 g left and nothing planned: both leave the list.
    expect(tuesdayList.rows.map((r) => r.foodId)).toEqual([ID.oil]);
    expect(tuesdayList.coveredByHome.map((c) => c.foodId)).toEqual([ID.pasta, ID.sauce]);
    const now = await loadWorld(ctx.store);
    expect(must(stockLevel(now.movements, { foodId: ID.milk, baseUnit: "ml" })).available.amount).toBe(250);
  });

  it("12. Check-in and intervals.icu: one weigh-in per day, manual wins, one source per session, steps marked whole-day", async () => {
    const manual = [
      { id: ID.weighMon, day: WEEK.mon, weightKg: 72.0 },
      { id: ID.weighTue, day: WEEK.tue, weightKg: 71.8 },
      { id: ID.weighThu, day: WEEK.thu, weightKg: 71.6 },
      { id: ID.weighSat, day: WEEK.sat, weightKg: 71.5 },
    ];
    for (const w of manual) {
      const made = must(createWeighIn({ ...w, source: "manual" }));
      await put(ctx, "weigh_ins", made.id, weighInToData(made));
    }

    // What intervals.icu would answer (synthetic). The last wellness item has no id and the activities include our own upload.
    const events = [{ id: 9001, category: "WORKOUT", start_date_local: "2026-11-03T07:30:00", type: "Run", name: "Easy run", description: "- 40m Z2", moving_time: 2400 }];
    const activities = [
      { id: "i7001", start_date_local: "2026-11-02T18:05:00", type: "Run", moving_time: 2400, distance: 6200, average_heartrate: 148, calories: 410, source: "GARMIN_CONNECT" },
      { id: "i7002", start_date_local: "2026-11-02T19:00:00", type: "WeightTraining", moving_time: 1800, external_id: "local-session-1" },
    ];
    const wellness = [
      { id: "2026-11-02", weight: 72.4, steps: 9120 },
      { id: "2026-11-04", weight: 71.7 },
      { id: "2026-11-05", steps: 0 },
      { id: "2026-11-06", weight: 71.4, steps: 11000 },
      { weight: 70 },
    ];
    const read = async (): Promise<IcuRecords> => {
      const world = await loadWorld(ctx.store);
      return must(icuToRecords({ events, activities, wellness }, { importWeight: true, ownExternalIds: new Set(["local-session-1"]), plan: world.plannedWorkouts, weighIns: world.weighIns }));
    };
    const first = await read();
    for (const d of first.drafts) await put(ctx, d.collection, d.id, d.data);

    expect(first.drafts.map((d) => `${d.collection}:${d.id}`).sort()).toEqual([
      `planned_workouts:${icuRecordId(icuKey("event", "9001"))}`,
      `weigh_ins:${icuRecordId(icuKey("wellness", "2026-11-04", "weight"))}`,
      `weigh_ins:${icuRecordId(icuKey("wellness", "2026-11-06", "weight"))}`,
    ].sort());
    // Monday already has a manual weigh-in: intervals.icu never goes on top of it.
    expect(first.untranslated.map((n) => `${n.icuId}:${n.reason}`)).toEqual(expect.arrayContaining(["2026-11-02:weight-kept-local", "2026-11-05:zero-steps", "i7002:echo-of-local-session"]));
    // The item without an id is quarantined with a one-line reason; the rest went on.
    expect(first.quarantined).toHaveLength(1);
    expect(first.quarantined[0]).toMatchObject({ kind: "wellness", index: 4, payload: { weight: 70 } });
    // 9120 and 11000 steps are the whole day; 0 steps is "not recorded", not a zero.
    expect(first.steps.map((s) => [s.day, s.steps, s.scope, s.provenance])).toEqual([[WEEK.mon, 9120, "whole-day", "measured"], [WEEK.fri, 11000, "whole-day", "measured"]]);

    const world = await loadWorld(ctx.store);
    expect(world.plannedWorkouts).toHaveLength(1);
    expect(world.plannedWorkouts[0]).toMatchObject({ day: WEEK.tue, sport: "running", source: "intervals", externalId: "9001" });
    expect(sortById(world.weighIns).map((w) => [w.day, w.weightKg, w.source]).sort()).toEqual([
      [WEEK.mon, 72, "manual"], [WEEK.tue, 71.8, "manual"], [WEEK.wed, 71.7, "intervals"], [WEEK.thu, 71.6, "manual"], [WEEK.fri, 71.4, "intervals"], [WEEK.sat, 71.5, "manual"],
    ].sort());

    // Reading the same answer again changes nothing: no drafts, the same activities and steps (stable ids).
    const second = await read();
    expect(second.drafts).toEqual([]);
    expect(second.activities).toEqual(first.activities);
    expect(second.steps).toEqual(first.steps);

    // The same run seen by the person (typed by hand at 18:00, 2500 s) and by the watch service: one session, not two.
    const mine = must(createActivity({ id: uuid(95), source: "manual", sport: "running", day: WEEK.mon, startMinute: 18 * 60, durationSeconds: 2500 }));
    const all = [mine, ...first.activities.map((a) => a.activity)];
    expect(first.activities).toHaveLength(1); // our own upload (i7002) never came back as a second session
    expect(must(weeklyVolume(all, WEEK.mon))).toMatchObject([{ sport: "running", sessions: 2 }]); // what double counting would give
    const merged = must(oneSourcePerSession(all, { sourcePriority: ["watch", "intervals", "manual"] }));
    expect(merged.duplicates.map((d) => d.activity.id)).toEqual([uuid(95)]);
    // One session: 2400 s and 6200 m, once.
    expect(must(weeklyVolume(merged.kept, WEEK.mon))).toEqual([{ sport: "running", sessions: 1, seconds: 2400, meters: 6200, sessionsWithDistance: 1 }]);
  });

  it("13. Progress: diet report, weight trend, habits and distance from the targets, all checked by hand", async () => {
    const world = await loadWorld(ctx.store);
    const foods = byId(world.foods);
    const recipes = byId(world.recipes);

    // Eaten, per day. Monday: the whole recipe (620 kcal, 23 P, 122.8 C, 3.6 F) + 3 eggs = 180 g (257.4 kcal, 22.68 P, 1.26 C, 17.1 F).
    // Tuesday: 3 eggs again + 250 ml milk (115 kcal, 8.5 P, 12 C, 4 F).
    const report = must(dietReport(world.plan, world.log, WEEK.mon, WEEK.wed, foods, recipes, undefined, { minimumCoverage: 0.8 }));
    expect(report.loggedDays).toBe(2);
    // Wednesday has no log: it is "not recorded", not a day with zero kcal.
    expect(report.days.map((d) => d.logged)).toEqual([true, true, false]);
    expect(report.days[2]?.totals).toBeNull();
    near(report.averages.kcal.perDay, (877.4 + 372.4) / 2); // 624.9
    near(report.averages.protein.perDay, (45.68 + 31.18) / 2); // 38.43
    near(report.averages.carbs.perDay, (124.06 + 13.26) / 2); // 68.66
    near(report.averages.fat.perDay, (20.7 + 21.1) / 2); // 20.9
    expect(report.averages.kcal).toMatchObject({ coverage: 1, reliable: true });
    // Energy per food: pasta 560, eggs 2 x 257.4 = 514.8, milk 115, sauce 60.
    expect(report.topByEnergy.map((f) => f.foodId)).toEqual([ID.pasta, ID.eggs, ID.milk, ID.sauce]);
    near(report.topByEnergy[0]?.kcal, 560);
    near(report.topByEnergy[1]?.kcal, 514.8);
    near(report.topByEnergy[0]?.energyShare, 560 / 1249.8);
    // Frequency: eggs on 2 days; the others on 1 (ties by id).
    expect(report.topByFrequency.map((f) => [f.foodId, f.days])).toEqual([[ID.eggs, 2], [ID.pasta, 1], [ID.sauce, 1], [ID.milk, 1]]);
    // Plan against log: every planned item was eaten; Monday ate 877.4 against a plan of 791.6 (+85.8), Tuesday exactly the plan.
    near(report.meanItemsShare, 1);
    near(report.meanDifferenceKcal, 42.9);
    const monday = must(adherence(world.plan, world.log, WEEK.mon, foods, recipes));
    near(monday.differenceKcal, 877.4 - 791.6);
    expect(monday).toMatchObject({ plannedItems: 2, eatenPlannedItems: 2, itemsShare: 1 });

    // Weight: manual Mon 72.0, Tue 71.8, Thu 71.6, Sat 71.5 and intervals.icu Wed 71.7, Fri 71.4; Sunday not weighed.
    const series = must(weightSeries(world.weighIns, WEEK.mon, WEEK.sun));
    expect(series.map((p) => p.weightKg)).toEqual([72, 71.8, 71.7, 71.6, 71.4, 71.5, null]);
    const average = must(movingAverage(series, 3));
    [72, 71.9, (72 + 71.8 + 71.7) / 3, 71.7, (71.7 + 71.6 + 71.4) / 3, 71.5, 71.45].forEach((expected, i) => near(average[i]?.average, expected));
    expect(average.map((a) => a.samples)).toEqual([1, 2, 3, 3, 3, 3, 2]);
    // Last three days (71.4, 71.5, -) = 71.45 against the three before (71.8, 71.7, 71.6) = 71.7.
    near(must(weeklyChange(series, { windowDays: 3, minSamples: 2 })), 71.45 - 71.7);

    // Habits: eggs twice, milk once on Tuesday, the recipe once on Monday.
    const habits = must(habitFrequencies(world.log, { from: WEEK.mon, to: WEEK.tue }));
    expect(habits.map((h) => [h.id, h.entries, h.days])).toEqual([[ID.eggs, 2, 2], [ID.milk, 1, 1], [ID.recipe, 1, 1]]);

    // Distance from targets, on the plan of Monday (791.6 kcal, 38.12 g protein, fibre unknown for the recipe).
    const planned = must(dayTotals(world.plan, WEEK.mon, foods, recipes));
    const deltas = targetDeltas(planned.nutrients, { kcal: { max: 700 }, protein: { min: 60 }, fibre: { min: 25 } }, { tolerance: 0.05, minimumCoverage: 0.8 });
    expect(deltas.kcal?.status).toBe("over");
    near(deltas.kcal?.amount, 91.6);
    near(deltas.kcal?.percent, 91.6 / 700);
    expect(deltas.protein?.status).toBe("under");
    near(deltas.protein?.amount, 38.12 - 60);
    expect(deltas.fibre).toEqual({ status: "unknown", amount: null, percent: null });
  });

  it("14. Second device and backup: everything arrives the same, twice is the same as once, a bad row is set aside", async () => {
    const other = backing.fresh();
    const deviceB = await session(other.open, "dev-b");
    const rows = await ctx.store.allRecords();
    const first = must(await ingestRemote(deviceB, rows, 7));
    expect(first).toEqual({ applied: rows.length, ignored: 0, quarantined: 0 });
    expect(await loadWorld(deviceB.store)).toEqual(await loadWorld(ctx.store));
    expect(await shoppingFor(await loadWorld(deviceB.store), prices, WEEK.tue, until)).toEqual(await list(WEEK.tue));
    expect(must(await ingestRemote(deviceB, rows, 7))).toEqual({ applied: 0, ignored: rows.length, quarantined: 0 });

    const bad = { collection: "plan_items", id: uuid(999), data: { id: uuid(999), day: "2026-13-45", slot: "lunch", ref: { kind: "food", foodId: ID.eggs, quantity: { amount: 1, unit: "piece" } } }, hlc: stamp(FLOW_NOW + 1), deleted: false };
    expect(must(await ingestRemote(deviceB, [bad]))).toEqual({ applied: 0, ignored: 0, quarantined: 1 });
    expect((await deviceB.store.listQuarantine())[0]?.reason).toContain("day");
    expect((await loadWorld(deviceB.store)).plan).toHaveLength(6);

    // A backup of device A restored on an empty store gives the same world.
    const text = await exportBackup(ctx);
    const empty = await session(backing.fresh().open, "dev-c");
    must(await restoreBackup(empty, text));
    expect(await loadWorld(empty.store)).toEqual(await loadWorld(ctx.store));
  });

  it("15. Reload at the end: nothing was lost, and the final world is what the steps left", async () => {
    const before = await loadWorld(ctx.store);
    await reload();
    const after = await loadWorld(ctx.store);
    expect(after).toEqual(before);
    expect(after.foods).toHaveLength(5);
    expect(after.log).toHaveLength(4);
    expect(after.weighIns).toHaveLength(6);
    expect(await ctx.store.listQuarantine()).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------ recalculation

describe("the shopping list follows its inputs", () => {
  const prices = flowPrices();
  const today = WEEK.mon;
  const until = WEEK.sun;

  async function seeded(): Promise<TestContext> {
    const ctx = await session(async () => createMemoryStore());
    const imported = must(importOffProduct(must(parseOffProduct(OFF_PASTA_ANSWER)), ID.pasta));
    await put(ctx, "foods", imported.food.id, foodToData(imported.food));
    for (const input of USER_FOODS) {
      const food = must(createFood(input));
      await put(ctx, "foods", food.id, foodToData(food));
    }
    const recipe = must(createRecipe({ id: ID.recipe, name: "Pasta al pomodoro", servings: 2, ingredients: [{ foodId: ID.pasta, quantity: qty(160, "g") }, { foodId: ID.sauce, quantity: qty(200, "g") }] }));
    await put(ctx, "recipes", recipe.id, recipeToData(recipe));
    for (const item of flowPlan()) await put(ctx, "plan_items", item.id, planItemToData(item));
    for (const m of flowPantry()) await put(ctx, "stock_movements", m.id, movementToData(m));
    return ctx;
  }
  const listOf = async (ctx: TestContext): Promise<ShoppingList> => shoppingFor(await loadWorld(ctx.store), prices, today, until);
  const summary = (l: ShoppingList): Array<[string, number, number | null]> => l.rows.map((r) => [r.foodId, r.purchase.quantity.amount, r.cost?.money.minor ?? null]);

  it("same input, same output, and the inputs are not touched", async () => {
    const ctx = await seeded();
    const world = await loadWorld(ctx.store);
    const snapshot = JSON.stringify(world);
    const one = shoppingFor(world, prices, today, until);
    const two = shoppingFor(world, prices, today, until);
    expect(two).toEqual(one);
    expect(JSON.stringify(world)).toBe(snapshot);
    expect(summary(one)).toEqual([[ID.pasta, 500, 120], [ID.sauce, 400, 150], [ID.eggs, 360, 180], [ID.oil, 500, null]]);
  });

  it("a recipe change (more pasta per serving) changes the packs and the cost", async () => {
    const ctx = await seeded();
    moveOn(ctx);
    // 800 g of pasta for 2 servings: Monday 800 g + Wednesday (1 serving) 400 g = 1200 g; home 100 g; to buy 1100 g
    // = 2.2 packs -> 3 packs = 1500 g; 1.5 kg x 2.40 EUR = 360 cents. The sauce is unchanged.
    const recipe = must(createRecipe({ id: ID.recipe, name: "Pasta al pomodoro", servings: 2, ingredients: [{ foodId: ID.pasta, quantity: qty(800, "g") }, { foodId: ID.sauce, quantity: qty(200, "g") }] }));
    await put(ctx, "recipes", recipe.id, recipeToData(recipe));
    const list = await listOf(ctx);
    const pasta = rowOf(list, ID.pasta);
    expect([pasta.needed.amount, pasta.toBuy.amount, pasta.purchase.packs, pasta.purchase.quantity.amount, pasta.purchase.leftover.amount]).toEqual([1200, 1100, 3, 1500, 400]);
    expect(pasta.cost?.money.minor).toBe(360);
    expect(rowOf(list, ID.sauce).purchase.quantity.amount).toBe(400);
  });

  it("a plan change (the Wednesday items removed) removes rows and the missing price", async () => {
    const ctx = await seeded();
    moveOn(ctx);
    must(await removeRecord(ctx, { collection: "plan_items", id: ID.wedLunch }));
    must(await removeRecord(ctx, { collection: "plan_items", id: ID.wedOil }));
    const list = await listOf(ctx);
    // Pasta 160 g - 100 g at home = 60 g -> 1 pack; sauce 200 g -> 1 pack; oil is no longer planned.
    const pasta = rowOf(list, ID.pasta);
    expect([pasta.needed.amount, pasta.toBuy.amount]).toEqual([160, 60]);
    expect(summary(list)).toEqual([[ID.pasta, 500, 120], [ID.sauce, 400, 150], [ID.eggs, 360, 180]]);
    expect(list.missingPrice).toEqual([]);
    const total = must(shoppingTotal(list, "EUR"));
    expect([total.cost.money.minor, total.partial]).toEqual([450, false]);
  });

  it("a stock change (500 g of pasta found at home) takes pasta off the list", async () => {
    const ctx = await seeded();
    moveOn(ctx);
    const found: StockMovement = { id: uuid(60), foodId: ID.pasta, day: WEEK.mon, kind: "correction-add", quantity: qty(500, "g") };
    await put(ctx, "stock_movements", found.id, movementToData(found));
    const list = await listOf(ctx);
    expect(list.rows.map((r) => r.foodId)).toEqual([ID.sauce, ID.eggs, ID.oil]);
    expect(list.coveredByHome.find((c) => c.foodId === ID.pasta)).toMatchObject({ needed: { amount: 240 }, covered: { amount: 240 } });
  });

  it("a plan item after the window, or before today, is not shopped for", async () => {
    const ctx = await seeded();
    moveOn(ctx);
    const nextWeek = must(createPlanItem({ id: uuid(61), day: addDays(WEEK.sun, 1), slot: "dinner", ref: { kind: "food", foodId: ID.oil, quantity: qty(100, "ml") } }));
    await put(ctx, "plan_items", nextWeek.id, planItemToData(nextWeek));
    expect(summary(await listOf(ctx))).toEqual([[ID.pasta, 500, 120], [ID.sauce, 400, 150], [ID.eggs, 360, 180], [ID.oil, 500, null]]);
    const oil = rowOf(await listOf(ctx), ID.oil);
    expect(oil.needed.amount).toBe(10);
  });
});

describe("pantry entries in other units, and weigh-ins in any order", () => {
  it("a pack of sauce entered as 1 pack is 400 g at home and leaves the list", async () => {
    const ctx = await session(async () => createMemoryStore());
    const sauce = must(createFood(USER_FOODS[0]));
    await put(ctx, "foods", sauce.id, foodToData(sauce));
    const recipe = must(createRecipe({ id: ID.recipe, name: "Sugo e basta", servings: 1, ingredients: [{ foodId: ID.sauce, quantity: qty(300, "g") }] }));
    await put(ctx, "recipes", recipe.id, recipeToData(recipe));
    const item = must(createPlanItem({ id: ID.monLunch, day: WEEK.mon, slot: "lunch", ref: { kind: "recipe", recipeId: recipe.id, servings: 1 } }));
    await put(ctx, "plan_items", item.id, planItemToData(item));
    const before = shoppingFor(await loadWorld(ctx.store), flowPrices(), WEEK.mon, WEEK.sun);
    expect(rowOf(before, ID.sauce).toBuy.amount).toBe(300);
    const pack: StockMovement = { id: uuid(62), foodId: ID.sauce, day: WEEK.before, kind: "correction-add", quantity: qty(1, "pack") };
    await put(ctx, "stock_movements", pack.id, movementToData(pack));
    const after = shoppingFor(await loadWorld(ctx.store), flowPrices(), WEEK.mon, WEEK.sun);
    expect(after.rows).toEqual([]);
    expect(after.coveredByHome).toMatchObject([{ foodId: ID.sauce, needed: { amount: 300 }, covered: { amount: 300 }, fullyCovered: true }]);
  });

  it.each([
    ["the imported id sorts first", uuid(1), uuid(2)],
    ["the typed id sorts first", uuid(2), uuid(1)],
  ])("a weight typed after the intervals.icu one wins, whichever id sorts first (%s)", async (_name, typedId, icuId) => {
    const ctx = await session(async () => createMemoryStore());
    const imported = must(createWeighIn({ id: icuId, day: WEEK.wed, weightKg: 71.7, source: "intervals" }));
    await put(ctx, "weigh_ins", imported.id, weighInToData(imported));
    const typed = must(createWeighIn({ id: typedId, day: WEEK.wed, weightKg: 72.5, source: "manual" }));
    await put(ctx, "weigh_ins", typed.id, weighInToData(typed));
    const world = await loadWorld(ctx.store);
    expect(world.weighIns).toHaveLength(2);
    expect(must(weightSeries(world.weighIns, WEEK.wed, WEEK.wed))).toEqual([{ day: WEEK.wed, weightKg: 72.5 }]);
  });
});

function moveOn(ctx: TestContext): void {
  ctx.setNow(ctx.now() + 60_000);
}

// ------------------------------------------------------------------------------------------------ inventory of the bridges

describe("what the flow can and cannot persist yet", () => {
  it("lists the collections that have a bridge, so a new one forces this test to be extended", () => {
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS).sort()).toEqual(["activities", "body_measurements", "daily_steps", "food_prices", "foods", "goals", "meal_log", "plan_items", "planned_consumption", "planned_workouts", "recipes", "shopping_extras", "stock_movements", "week_templates", "weigh_ins", "workout_sessions"]);
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS).sort()).toEqual(["activities", "daily_steps", "food_prices", "foods", "goals", "meal_log", "personal_records", "plan_items", "planned_consumption", "planned_workouts", "recipes", "record_dismissals", "shopping_extras", "stock_movements", "week_templates", "weigh_ins", "workout_sessions"]);
  });
});
