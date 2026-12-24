import { isIsoDate, type IsoDate } from "./calendar";
import type { MealLogEntry } from "./checkin";
import { amountInBasis, type Food } from "./food";
import type { Quantity } from "./quantity";
import type { Recipe } from "./recipe";
import { err, ok, type Result } from "./result";

/**
 * Vitamins and minerals. They live beside the foods (one `FoodMicros` per food, in the same basis: per 100 g or 100 ml), because most
 * foods do not have them and each value has its own source. An absent value is UNKNOWN, never 0, and nothing here estimates it.
 * The unit is fixed by the key, so a value can never be read in the wrong one.
 */

export const MICRO_UNITS = {
  calcium: "mg",
  iron: "mg",
  magnesium: "mg",
  potassium: "mg",
  zinc: "mg",
  phosphorus: "mg",
  copper: "mg",
  iodine: "µg",
  selenium: "µg",
  vitaminA: "µg",
  vitaminC: "mg",
  vitaminD: "µg",
  vitaminE: "mg",
  vitaminK: "µg",
  vitaminB2: "mg",
  vitaminB6: "mg",
  folate: "µg",
  vitaminB12: "µg",
} as const;
export type MicroKey = keyof typeof MICRO_UNITS;
export type MicroUnit = (typeof MICRO_UNITS)[MicroKey];
export const MICRO_KEYS = Object.freeze(Object.keys(MICRO_UNITS)) as readonly MicroKey[];

/** Where a value was read. There is no «ai-estimate» on purpose: a model never writes a micronutrient. */
export const MICRO_SOURCES = ["label", "open-food-facts", "reference"] as const;
export type MicroSource = (typeof MICRO_SOURCES)[number];

export type MicroValue = Readonly<{ value: number; source: MicroSource }>;
export type FoodMicros = Readonly<{ foodId: string; per100: Readonly<Partial<Record<MicroKey, MicroValue>>> }>;
export type MicrosError = "invalid-food" | "invalid-nutrient" | "invalid-value" | "invalid-source" | "no-values";

/** 100 g of food cannot hold more than 100 g of anything: a larger number is a mistake of unit. */
const MAX_PER_100 = { mg: 100_000, "µg": 100_000_000 } as const;

export function isMicroKey(value: unknown): value is MicroKey {
  return typeof value === "string" && Object.hasOwn(MICRO_UNITS, value);
}

export function createFoodMicros(foodId: string, per100: Readonly<Record<string, MicroValue | undefined>>): Result<FoodMicros, MicrosError> {
  if (typeof foodId !== "string" || foodId.trim() === "") return err("invalid-food");
  const out: Partial<Record<MicroKey, MicroValue>> = {};
  for (const [key, entry] of Object.entries(per100)) {
    if (!isMicroKey(key)) return err("invalid-nutrient");
    if (entry === undefined) continue;
    if (typeof entry.value !== "number" || !Number.isFinite(entry.value) || entry.value < 0 || entry.value > MAX_PER_100[MICRO_UNITS[key]]) return err("invalid-value");
    if (!(MICRO_SOURCES as readonly unknown[]).includes(entry.source)) return err("invalid-source");
    out[key] = Object.freeze({ value: entry.value, source: entry.source });
  }
  if (Object.keys(out).length === 0) return err("no-values");
  return ok(Object.freeze({ foodId, per100: Object.freeze(out) }));
}

/**
 * New readings put next to what is already there: a value typed from the label is never replaced by a database; anything else is
 * replaced by the newer reading. A nutrient the new source does not state keeps its old value.
 */
export function mergeMicros(held: FoodMicros | undefined, read: FoodMicros): FoodMicros {
  const per100: Partial<Record<MicroKey, MicroValue>> = { ...held?.per100 };
  for (const key of MICRO_KEYS) {
    const next = read.per100[key];
    if (next === undefined || (per100[key]?.source === "label" && next.source !== "label")) continue;
    per100[key] = next;
  }
  return Object.freeze({ foodId: read.foodId, per100: Object.freeze(per100) });
}

// ---------------------------------------------------------------------------------------------
// What was eaten
// ---------------------------------------------------------------------------------------------

export type MicroContribution = Readonly<{ foodId: string; amount: number }>;

export type MicroIntake = Readonly<{
  key: MicroKey;
  /** Average per LOGGED day of what is known; a lower bound while `coverage` is below 1, `null` when no food eaten has the datum. */
  perDay: number | null;
  /** Share (0..1) of the energy eaten that comes from foods with this datum. */
  coverage: number;
  /** The foods that bring it, per logged day, the largest first. */
  sources: readonly MicroContribution[];
}>;

export type MicroReport = Readonly<{
  from: IsoDate;
  to: IsoDate;
  /** Days with at least one entry; the averages are over these, a day not logged is not a day of zero. */
  loggedDays: number;
  intakes: readonly MicroIntake[];
  /** Foods eaten in the period, by energy (highest first), that lack at least one datum: where filling in helps most. */
  incomplete: readonly Readonly<{ foodId: string; kcal: number; known: number }>[];
  /** Entries left out of the figures: a recipe or a food that is gone, or a quantity without a conversion. */
  unreadable: number;
}>;

type Eaten = { readonly foodId: string; readonly food: Food; readonly basisAmount: number };

function partsOf(entry: MealLogEntry, foods: ReadonlyMap<string, Food>, recipes: ReadonlyMap<string, Recipe>): readonly Eaten[] | null {
  if (entry.ref === undefined) return [];
  const wanted: { foodId: string; quantity: Quantity; factor: number }[] = [];
  if (entry.ref.kind === "food") wanted.push({ foodId: entry.ref.foodId, quantity: entry.ref.quantity, factor: 1 });
  else {
    const recipe = recipes.get(entry.ref.recipeId);
    if (recipe === undefined) return null;
    for (const i of recipe.ingredients) wanted.push({ foodId: i.foodId, quantity: i.quantity, factor: entry.ref.servings / recipe.servings });
  }
  const parts: Eaten[] = [];
  for (const { foodId, quantity, factor } of wanted) {
    const food = foods.get(foodId);
    if (food === undefined) return null;
    const amount = amountInBasis(food, quantity);
    if (!amount.ok) return null;
    parts.push({ foodId, food, basisAmount: amount.value * factor });
  }
  return parts;
}

/**
 * Average intake of each micronutrient over the logged days of a period. The coverage is weighted by energy: free energy and foods
 * without the datum lower it. A food whose energy is unknown adds its micronutrients but cannot weigh in the coverage; a period with
 * no known energy has coverage 0.
 */
export function microReport(
  log: readonly MealLogEntry[],
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
  micros: ReadonlyMap<string, FoodMicros>,
  from: IsoDate,
  to: IsoDate,
): Result<MicroReport, "invalid-period"> {
  if (!isIsoDate(from) || !isIsoDate(to) || to < from) return err("invalid-period");
  const days = new Set<IsoDate>();
  const eaten = new Map<string, { food: Food; amount: number }>();
  let freeKcal = 0;
  let unreadable = 0;
  for (const entry of log) {
    if (entry.day < from || entry.day > to) continue;
    days.add(entry.day);
    if (entry.free !== undefined) {
      freeKcal += entry.free.kcal;
      continue;
    }
    const parts = partsOf(entry, foods, recipes);
    if (parts === null) {
      unreadable += 1;
      continue;
    }
    for (const part of parts) eaten.set(part.foodId, { food: part.food, amount: (eaten.get(part.foodId)?.amount ?? 0) + part.basisAmount });
  }
  const n = days.size;
  const energy = (e: { food: Food; amount: number }): number => ((e.food.per100.kcal ?? 0) * e.amount) / 100;
  let totalKcal = freeKcal;
  for (const e of eaten.values()) totalKcal += energy(e);

  const intakes = MICRO_KEYS.map((key): MicroIntake => {
    let total = 0;
    let covered = 0;
    let known = false;
    const sources: MicroContribution[] = [];
    for (const [foodId, e] of eaten) {
      const value = micros.get(foodId)?.per100[key];
      if (value === undefined) continue;
      known = true;
      const amount = (value.value * e.amount) / 100;
      total += amount;
      covered += energy(e);
      if (amount > 0) sources.push({ foodId, amount: amount / n });
    }
    sources.sort((a, b) => b.amount - a.amount || (a.foodId < b.foodId ? -1 : 1));
    return { key, perDay: known ? total / n : null, coverage: totalKcal > 0 ? covered / totalKcal : 0, sources };
  });
  const incomplete = [...eaten]
    .map(([foodId, e]) => ({ foodId, kcal: energy(e), known: Object.keys(micros.get(foodId)?.per100 ?? {}).length }))
    .filter((x) => x.known < MICRO_KEYS.length)
    .sort((a, b) => b.kcal - a.kcal || (a.foodId < b.foodId ? -1 : 1));
  return ok({ from, to, loggedDays: n, intakes, incomplete, unreadable });
}

// ---------------------------------------------------------------------------------------------
// Against a reference value
// ---------------------------------------------------------------------------------------------

/** Below this share of known data a figure under the reference gets no verdict: it may only be missing data. An engineering choice, stated on screen. */
export const MICRO_MIN_COVERAGE = 0.8;

/** The reference of a nutrient for one person: a single value (`low` = `high`) or a range, when something the app does not know decides. */
export type MicroReference = Readonly<{ low: number; high: number; upper?: number }>;

/**
 * `reached`: at or above the reference, even with incomplete data (what is known is a lower bound). `partly`: inside the range.
 * `below`: under it, with enough data. `unknown`: under it, but too much is missing. `above-upper`: over the tolerable upper level.
 */
export type MicroVerdict = "reached" | "partly" | "below" | "unknown" | "above-upper";

export function microVerdict(intake: Pick<MicroIntake, "perDay" | "coverage">, reference: MicroReference): MicroVerdict {
  if (intake.perDay === null) return "unknown";
  if (reference.upper !== undefined && intake.perDay > reference.upper) return "above-upper";
  if (intake.perDay >= reference.high) return "reached";
  if (intake.coverage < MICRO_MIN_COVERAGE) return "unknown";
  return intake.perDay >= reference.low ? "partly" : "below";
}
