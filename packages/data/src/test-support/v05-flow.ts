import {
  buildShoppingList,
  conversionFor,
  consumptionMovement,
  createMoney,
  createPlanItem,
  createPrice,
  createQuantity,
  isIsoDate,
  shoppingNeeds,
  toPlannedConsumption,
  type Food,
  type FoodStockSpec,
  type IsoDate,
  type MealLogEntry,
  type Money,
  type PlanItem,
  type PlannedWorkout,
  type Price,
  type Quantity,
  type Recipe,
  type Result,
  type ShoppingList,
  type StockMovement,
  type Unit,
  type WeighIn,
} from "@sinew/domain";
import { putRecord } from "../context";
import type { Json } from "../json";
import { nameUuid } from "../name-uuid";
import type { LocalStore } from "../store";
import { foodFromData, movementFromData, planItemFromData, recipeFromData } from "../domain-records";
import { mealLogFromData, plannedWorkoutFromData, weighInFromData } from "../training-records";
import { uuid, type TestContext } from "./fixtures";

/**
 * Synthetic data for the V0.5 domain+data flow test (SNW-284 without the interface). Nothing here comes from a real
 * backup, a real product or a real account: every id, name, number and barcode is invented.
 */

// ---------------------------------------------------------------- small helpers

export function must<T, E>(result: Result<T, E>): T {
  if (!result.ok) throw new Error(`unexpected error: ${JSON.stringify(result.error)}`);
  return result.value;
}

export function day(text: string): IsoDate {
  if (!isIsoDate(text)) throw new Error(`not a calendar date: ${text}`);
  return text;
}

export const qty = (amount: number, unit: Unit): Quantity => must(createQuantity(amount, unit));
export const eur = (cents: number): Money => must(createMoney(cents, "EUR"));

/** Epoch ms of the synthetic day the flow starts (2026-11-02 08:00 UTC): the injected clock, never the real one. */
export const FLOW_NOW = Date.UTC(2026, 10, 2, 8, 0, 0);

/** The week of the flow: Monday to Sunday. */
export const WEEK = {
  mon: day("2026-11-02"),
  tue: day("2026-11-03"),
  wed: day("2026-11-04"),
  thu: day("2026-11-05"),
  fri: day("2026-11-06"),
  sat: day("2026-11-07"),
  sun: day("2026-11-08"),
  /** The day the pantry was counted, before the week starts. */
  before: day("2026-11-01"),
} as const;

// ---------------------------------------------------------------- ids

export const ID = {
  pasta: uuid(1),
  sauce: uuid(2),
  eggs: uuid(3),
  milk: uuid(4),
  oil: uuid(5),
  recipe: uuid(20),
  monLunch: uuid(30),
  monBreakfast: uuid(31),
  tueBreakfast: uuid(32),
  tueSnack: uuid(33),
  wedLunch: uuid(34),
  wedOil: uuid(35),
  stockPasta: uuid(40),
  stockEggs: uuid(41),
  stockMilk: uuid(42),
  logMonLunch: uuid(70),
  logMonBreakfast: uuid(71),
  logTueBreakfast: uuid(72),
  logTueSnack: uuid(73),
  weighMon: uuid(90),
  weighTue: uuid(91),
  weighThu: uuid(92),
  weighSat: uuid(93),
} as const;

/** A namespace of the test only: ids derived from it are stable, so doing the same thing twice writes the same record. */
const FLOW_NAMESPACE = "9d1c6f1e-3b52-4d0e-8a47-5b2f0c7e6a11";
export const derivedId = (name: string): string => nameUuid(FLOW_NAMESPACE, name);

// ---------------------------------------------------------------- Open Food Facts (what the API would send)

/** An OFF answer for a product: strings and commas where OFF uses them, no fibre and no saturated fat stated. */
export const OFF_PASTA_ANSWER = {
  code: "8000000000019",
  status: 1,
  product: {
    code: "8000000000019",
    product_name: "Pasta test",
    product_name_it: "Pasta di prova",
    brands: "Acme, Acme Bio",
    quantity: "500 g",
    product_quantity: "500",
    product_quantity_unit: "g",
    serving_quantity: 80,
    nutriments: { "energy-kcal_100g": 350, proteins_100g: "12.5", carbohydrates_100g: "70,5", fat_100g: 2, sugars_100g: 3.5, sodium_100g: "0.004" },
  },
} as const;

// ---------------------------------------------------------------- foods, recipe, plan, pantry (domain inputs)

const unitOf = (food: { basis: "g" | "ml" }): Unit => food.basis;
export { unitOf };

/** The foods that do not come from OFF. `fibre: null` is unknown; `fibre: 0` (eggs, milk) is a measured zero. */
export const USER_FOODS = [
  { id: ID.sauce, name: "Sugo di prova", basis: "g", per100: { kcal: 30, protein: 1.5, carbs: 5, fat: 0.2, fibre: null, sugars: 4, saturated: null, salt: 0.6 }, source: "label", packSize: qty(400, "g") },
  { id: ID.eggs, name: "Uova di prova", basis: "g", per100: { kcal: 143, protein: 12.6, carbs: 0.7, fat: 9.5, fibre: 0, sugars: 0.4, saturated: 3.1, salt: 0.36 }, source: "user", pieceSize: qty(60, "g"), packSize: qty(360, "g") },
  { id: ID.milk, name: "Latte di prova", basis: "ml", per100: { kcal: 46, protein: 3.4, carbs: 4.8, fat: 1.6, fibre: 0, sugars: 4.8, saturated: 1, salt: 0.1 }, source: "user", packSize: qty(1, "l") },
  { id: ID.oil, name: "Olio di prova", basis: "ml", per100: { kcal: 884, protein: 0, carbs: 0, fat: 100, saturated: 14 }, source: "user", packSize: qty(500, "ml") },
] as const;

/** Prices are not stored anywhere yet (no collection): the flow passes the same prices in again after a reload. */
export function flowPrices(): ReadonlyMap<string, Price> {
  const asOf = day("2026-10-30");
  const price = (foodId: string, cents: number, per: Quantity): [string, Price] => [foodId, must(createPrice(eur(cents), per, "user", asOf, true))];
  return new Map([
    price(ID.pasta, 240, qty(1, "kg")),
    price(ID.sauce, 150, qty(1, "pack")),
    price(ID.eggs, 30, qty(1, "piece")),
    price(ID.milk, 120, qty(1, "l")),
  ]);
}

export function planInput(id: string, dayOf: IsoDate, slot: string, ref: PlanItem["ref"]): PlanItem {
  return must(createPlanItem({ id, day: dayOf, slot, ref }));
}

/** The plan of the week: what the person INTENDS to eat. */
export function flowPlan(): readonly PlanItem[] {
  return [
    planInput(ID.monBreakfast, WEEK.mon, "breakfast", { kind: "food", foodId: ID.eggs, quantity: qty(2, "piece") }),
    planInput(ID.monLunch, WEEK.mon, "lunch", { kind: "recipe", recipeId: ID.recipe, servings: 2 }),
    planInput(ID.tueBreakfast, WEEK.tue, "breakfast", { kind: "food", foodId: ID.eggs, quantity: qty(3, "piece") }),
    planInput(ID.tueSnack, WEEK.tue, "snack", { kind: "food", foodId: ID.milk, quantity: qty(250, "ml") }),
    planInput(ID.wedLunch, WEEK.wed, "lunch", { kind: "recipe", recipeId: ID.recipe, servings: 1 }),
    planInput(ID.wedOil, WEEK.wed, "lunch", { kind: "food", foodId: ID.oil, quantity: qty(10, "ml") }),
  ];
}

/** What was counted at home the day before the week: REAL stock, entered as corrections. */
export function flowPantry(): readonly StockMovement[] {
  return [
    { id: ID.stockPasta, foodId: ID.pasta, day: WEEK.before, kind: "correction-add", quantity: qty(100, "g") },
    { id: ID.stockEggs, foodId: ID.eggs, day: WEEK.before, kind: "correction-add", quantity: qty(2, "piece") },
    { id: ID.stockMilk, foodId: ID.milk, day: WEEK.before, kind: "correction-add", quantity: qty(0.5, "l") },
  ];
}

// ---------------------------------------------------------------- reading the store back, as the app would

export interface World {
  readonly foods: readonly Food[];
  readonly recipes: readonly Recipe[];
  readonly plan: readonly PlanItem[];
  readonly movements: readonly StockMovement[];
  readonly log: readonly MealLogEntry[];
  readonly weighIns: readonly WeighIn[];
  readonly plannedWorkouts: readonly PlannedWorkout[];
}

async function readCollection<T>(store: LocalStore, collection: string, from: (data: unknown) => Result<T, string>): Promise<T[]> {
  const rows = await store.list(collection);
  return rows.map((row) => {
    const read = from(row.data);
    if (!read.ok) throw new Error(`${collection}/${row.id}: ${read.error}`);
    return read.value;
  });
}

/** Everything the screens need, read through the `*FromData` bridges. A record the bridge refuses throws: it was validated on the way in. */
export async function loadWorld(store: LocalStore): Promise<World> {
  return {
    foods: await readCollection(store, "foods", foodFromData),
    recipes: await readCollection(store, "recipes", recipeFromData),
    plan: await readCollection(store, "plan_items", planItemFromData),
    movements: await readCollection(store, "stock_movements", movementFromData),
    log: await readCollection(store, "meal_log", mealLogFromData),
    weighIns: await readCollection(store, "weigh_ins", weighInFromData),
    plannedWorkouts: await readCollection(store, "planned_workouts", plannedWorkoutFromData),
  };
}

export const byId = <T extends { readonly id: string }>(items: readonly T[]): ReadonlyMap<string, T> => new Map(items.map((i) => [i.id, i]));

// ---------------------------------------------------------------- glue the app will need (kept here until the domain has it)

/**
 * How one food is counted at home: in its basis unit, with the declared piece size (else the pack size) so that
 * "2 eggs" or "1 pack" and "120 g" are the same stock. The ledger accepts ONE conversion per food, so a food that
 * declares both a piece and a pack cannot be counted in both (see docs/claims/v05-flow.md).
 */
export function stockSpec(food: Food): FoodStockSpec {
  const conversion = conversionFor(food, "piece") ?? conversionFor(food, "pack");
  return conversion === undefined ? { foodId: food.id, baseUnit: unitOf(food) } : { foodId: food.id, baseUnit: unitOf(food), conversion };
}

/** Plan items that have a log entry pointing at them are fulfilled: the plan stops reserving stock for them. */
export function fulfilledBy(log: readonly MealLogEntry[]): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const entry of log) if (entry.plannedItemId !== undefined) map.set(entry.plannedItemId, entry.id);
  return map;
}

/** The shopping list of a window: a pure view over what the store holds. The same world gives the same list. */
export function shoppingFor(world: World, prices: ReadonlyMap<string, Price>, today: IsoDate, until: IsoDate): ShoppingList {
  const recipes = byId(world.recipes);
  const planned = must(toPlannedConsumption(world.plan, recipes, fulfilledBy(world.log)));
  const projections = must(shoppingNeeds(world.foods.map(stockSpec), world.movements, planned, today, until));
  return must(buildShoppingList(projections, byId(world.foods), prices));
}

/**
 * Eating something for real, as stock: one consumption movement per ingredient, with an id derived from the log entry
 * and the food, so recording the same meal twice writes the same movements.
 */
export function consumptionFor(entry: MealLogEntry, recipes: ReadonlyMap<string, Recipe>): readonly StockMovement[] {
  const asPlanItem = must(createPlanItem({ id: entry.id, day: entry.day, slot: entry.slot, ref: entry.ref }));
  return must(toPlannedConsumption([asPlanItem], recipes, new Map())).map((p) => consumptionMovement(derivedId(`consumption:${entry.id}:${p.foodId}`), p.foodId, p.day, p.quantity));
}

// ---------------------------------------------------------------- writing through the store

export async function put(ctx: TestContext, collection: string, id: string, data: Json): Promise<void> {
  const written = await putRecord(ctx, { collection, id }, data);
  if (!written.ok) throw new Error(`${collection}/${id}: ${JSON.stringify(written.error)}`);
}
