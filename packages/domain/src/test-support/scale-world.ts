import { addDays, isIsoDate, type IsoDate } from "../calendar";
import { createWeighIn, type MealLogEntry, type WeighIn } from "../checkin";
import { createFood, type Aisle, type Food } from "../food";
import type { FoodStockSpec, StockMovement } from "../ledger";
import { createPlanItem, type PlanItem, type PlanRef } from "../mealplan";
import { createMoney, createPrice, type Price } from "../money";
import { createQuantity, type Quantity, type Unit } from "../quantity";
import { createRecipe, type Recipe } from "../recipe";
import type { Result } from "../result";
import { stockSpecOf } from "../shopping";

/**
 * A deterministic, SYNTHETIC world of years of use, for the scale tests: every id, name and number is invented.
 * The same options always give the same world (an xorshift stream from the seed; no clock, no Math).
 * Defaults are about five years: 1 800 days of plan (9 000 entries), 15 000 stock movements, 5 000 log entries,
 * 2 000 foods, 400 recipes and 1 800 weigh-ins.
 */
export type ScaleOptions = Readonly<{
  seed: number;
  days: number;
  foods: number;
  recipes: number;
  movements: number;
  planPerDay: number;
  logEntries: number;
  weighIns: number;
}>;

export const SCALE_DEFAULTS: ScaleOptions = Object.freeze({
  seed: 20_261_028,
  days: 1800,
  foods: 2000,
  recipes: 400,
  movements: 15_000,
  planPerDay: 5,
  logEntries: 5000,
  weighIns: 1800,
});

export type ScaleWorld = Readonly<{
  /** First day of the history. */
  start: IsoDate;
  /** The last day of the history: the day "today" of a screen. */
  today: IsoDate;
  foods: ReadonlyMap<string, Food>;
  recipes: ReadonlyMap<string, Recipe>;
  prices: ReadonlyMap<string, Price>;
  specs: readonly FoodStockSpec[];
  movements: readonly StockMovement[];
  plan: readonly PlanItem[];
  log: readonly MealLogEntry[];
  weighIns: readonly WeighIn[];
}>;

const SLOTS = ["breakfast", "lunch", "snack", "dinner", "evening"] as const;
const AISLES_USED: readonly Aisle[] = ["produce", "meat", "fish", "dairy", "bakery", "pantry", "frozen", "snacks", "drinks", "other"];
const START: IsoDate = ((): IsoDate => {
  const text = "2021-11-01";
  if (!isIsoDate(text)) throw new Error(text);
  return text;
})();

function must<T, E>(result: Result<T, E>): T {
  if (!result.ok) throw new Error(`scale world: unexpected error ${JSON.stringify(result.error)}`);
  return result.value;
}

/** xorshift32 (a number in [0, 1) per call): only shifts and xors, so it needs no Math. */
export function stream(seed: number): () => number {
  let x = (seed >>> 0) || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 4_294_967_296;
  };
}

const qty = (amount: number, unit: Unit): Quantity => must(createQuantity(amount, unit));

/** Ids are UUID-shaped, so the same world can be stored as records; the first group names the kind. */
const KIND = { food: "f0000001", recipe: "ec100001", plan: "a0000001", movement: "b0000001", log: "c0000001", weight: "d0000001" } as const;
const idOf = (kind: keyof typeof KIND, n: number): string => `${KIND[kind]}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

export function scaleWorld(overrides: Partial<ScaleOptions> = {}): ScaleWorld {
  const o: ScaleOptions = { ...SCALE_DEFAULTS, ...overrides };
  const random = stream(o.seed);
  const below = (n: number): number => {
    const v = random() * n;
    return v - (v % 1);
  };
  /** Skewed towards low indexes: a few foods are eaten and bought all the time, most rarely. */
  const popular = (n: number): number => {
    const r = random();
    const v = r * r * n;
    return v - (v % 1);
  };

  const foods = new Map<string, Food>();
  const prices = new Map<string, Price>();
  for (let i = 0; i < o.foods; i += 1) {
    const id = idOf("food", i);
    const kcal = 20 + below(600);
    const food = must(createFood({
      id,
      name: `Synthetic food ${i}`,
      basis: "g",
      source: "user",
      per100: { kcal, protein: 1 + below(25), carbs: below(40), fat: below(20), fibre: below(8), sugars: below(10), saturated: below(5), salt: below(2) },
      ...(i % 5 === 0 ? { pieceSize: qty(30 + below(100), "g") } : {}),
      ...(i % 5 === 1 || i % 5 === 2 ? { packSize: qty(250 * (1 + below(4)), "g") } : {}),
      aisle: AISLES_USED[i % AISLES_USED.length] ?? "other",
    }));
    foods.set(id, food);
    if (i % 5 !== 4) prices.set(id, must(createPrice(must(createMoney(100 + below(900), "EUR")), qty(1000, "g"), "user", START, true)));
  }
  const foodIds = [...foods.keys()];
  const foodAt = (i: number): string => foodIds[i % foodIds.length] ?? "";

  const recipes = new Map<string, Recipe>();
  for (let i = 0; i < o.recipes; i += 1) {
    const id = idOf("recipe", i);
    const base = below(foodIds.length);
    const ingredients = [0, 1, 2, 3].map((k) => ({ foodId: foodAt(base + k * 7), quantity: qty(50 + below(300), "g") }));
    recipes.set(id, must(createRecipe({ id, name: `Synthetic recipe ${i}`, servings: 1 + below(4), ingredients })));
  }
  const recipeIds = [...recipes.keys()];

  const today = addDays(START, o.days - 1);
  const ref = (): PlanRef => {
    if (random() < 0.2 && recipeIds.length > 0) return { kind: "recipe", recipeId: recipeIds[popular(recipeIds.length)] ?? "", servings: 1 + below(3) };
    return { kind: "food", foodId: foodAt(popular(foodIds.length)), quantity: qty(40 + below(260), "g") };
  };

  const plan: PlanItem[] = [];
  for (let d = 0; d < o.days; d += 1) {
    const day = addDays(START, d);
    for (let k = 0; k < o.planPerDay; k += 1) {
      plan.push(must(createPlanItem({ id: idOf("plan", d * o.planPerDay + k), day, slot: SLOTS[k % SLOTS.length] ?? "snack", ref: ref() })));
    }
  }

  const log: MealLogEntry[] = [];
  for (let i = 0; i < o.logEntries; i += 1) {
    const d = below(o.days);
    const planned = plan[d * o.planPerDay + below(o.planPerDay)];
    const linked = random() < 0.6 && planned !== undefined;
    log.push(Object.freeze({
      id: idOf("log", i),
      day: addDays(START, d),
      slot: SLOTS[below(SLOTS.length)] ?? "snack",
      ref: ref(),
      ...(linked ? { plannedItemId: planned.id } : {}),
    }));
  }

  const movements: StockMovement[] = [];
  const plain: string[] = [];
  for (let i = 0; i < o.movements; i += 1) {
    const id = idOf("movement", i);
    const day = addDays(START, below(o.days));
    const roll = random();
    if (roll < 0.02 && plain.length > 0) {
      const target = plain[below(plain.length)] ?? "";
      movements.push({ id, foodId: foodAt(0), day, kind: "reversal", reverses: target });
      plain.splice(plain.indexOf(target), 1);
      continue;
    }
    const foodId = foodAt(popular(foodIds.length));
    const food = must(foodOf(foods, foodId));
    const amount = food.pieceSize !== null && random() < 0.5 ? qty(1 + below(6), "piece") : qty(100 + below(900), "g");
    const kind = roll < 0.3 ? "purchase" : roll < 0.9 ? "consumption" : roll < 0.95 ? "correction-add" : roll < 0.98 ? "correction-remove" : "waste";
    const paid = kind === "purchase" && random() < 0.85 ? must(createMoney(100 + below(2000), "EUR")) : undefined;
    movements.push({ id, foodId, day, kind, quantity: amount, ...(paid === undefined ? {} : { paid }) });
    plain.push(id);
  }

  const weighIns: WeighIn[] = [];
  for (let i = 0; i < o.weighIns; i += 1) {
    weighIns.push(must(createWeighIn({ id: idOf("weight", i), day: addDays(START, i), weightKg: 70 + below(100) / 10, source: i % 3 === 0 ? "scale" : "manual" })));
  }

  return Object.freeze({
    start: START,
    today,
    foods,
    recipes,
    prices,
    specs: foodIds.map((id) => stockSpecOf(must(foodOf(foods, id)))),
    movements,
    plan,
    log,
    weighIns,
  });
}

function foodOf(foods: ReadonlyMap<string, Food>, id: string): Result<Food, string> {
  const food = foods.get(id);
  return food === undefined ? { ok: false, error: `no food ${id}` } : { ok: true, value: food };
}
