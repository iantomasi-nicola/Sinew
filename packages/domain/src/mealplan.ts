import { addDays, isIsoDate, isMonday, toDayNumber, type IsoDate } from "./calendar";
import { createFreeIntake, freeNutrients, type FreeIntake } from "./freeintake";
import { conversionFor, nutrientsOf, type Food } from "./food";
import { costOf, scaleMoney, sumCosts, type Cost, type Currency, type Price } from "./money";
import { NUTRIENT_KEYS, scaleNutrients, sumNutrients, type NutrientAmounts, type NutrientKey, type NutrientTotals } from "./nutrition";
import type { PlannedConsumption } from "./projection";
import { scaleQuantity, type Quantity } from "./quantity";
import { recipeCost, type Recipe } from "./recipe";
import { err, ok, type Result } from "./result";

/**
 * The meal plan: what is INTENDED to be eaten, per day and slot. It is neither stock nor consumption:
 * it only becomes planned consumption (a reservation in a projection) through `toPlannedConsumption`.
 */
export type PlanRef =
  | Readonly<{ kind: "food"; foodId: string; quantity: Quantity }>
  | Readonly<{ kind: "recipe"; recipeId: string; servings: number }>
  /**
   * A planned treat: free energy (kcal, macros only if known) with no food chosen. It counts in the totals and the limits of
   * its day, takes nothing from the pantry and adds nothing to the shopping list.
   */
  | Readonly<{ kind: "free"; free: FreeIntake }>;

/** A reference to something from the app (a food or a recipe): what the log, the habits and the auto-fill work with. */
export type FoodRef = Exclude<PlanRef, Readonly<{ kind: "free" }>>;

export type PlanItem = Readonly<{
  id: string;
  day: IsoDate;
  /** Free label of the meal ("breakfast", "lunch", ...): the plan does not fix a list of slots. */
  slot: string;
  ref: PlanRef;
  /** A locked item survives clearing and cannot be moved or swapped. */
  locked?: boolean;
  /**
   * A planned meal the person will not eat (Q1 a): it stays visible, but it is neither eaten nor a deficit, so it is out of the
   * gap and of the adherence (`activePlan`). Absent when not skipped: records written before this existed are valid as they are.
   */
  skipped?: boolean;
}>;

export type PlanItemInput = Readonly<{
  id: string;
  day: IsoDate;
  slot: string;
  ref: PlanRef;
  locked?: boolean;
  skipped?: boolean;
}>;

export type PlanError =
  | "invalid-id"
  | "invalid-day"
  | "invalid-slot"
  | "invalid-ref"
  | "invalid-quantity"
  | "invalid-servings"
  | "invalid-free-intake"
  | "unknown-food"
  | "unknown-recipe"
  | "unknown-item"
  | "conversion-required"
  | "currency-mismatch"
  | "out-of-range"
  | "locked"
  | "missing-ids"
  | "duplicate-id"
  | "same-day"
  | "same-meal"
  | "same-week"
  | "not-monday";

/** Shared with the week templates: one rule for what an empty text is. */
export function blank(value: unknown): boolean {
  return typeof value !== "string" || value.trim() === "";
}

/** Checks a reference (a food with a positive quantity, a recipe with positive servings) and returns it frozen. */
export function createPlanRef(ref: PlanRef): Result<PlanRef, PlanError> {
  if (ref.kind === "food") {
    if (blank(ref.foodId)) return err("invalid-ref");
    if (typeof ref.quantity.amount !== "number" || !Number.isFinite(ref.quantity.amount) || !(ref.quantity.amount > 0)) {
      return err("invalid-quantity");
    }
    return ok(Object.freeze({ kind: "food", foodId: ref.foodId, quantity: ref.quantity }));
  }
  if (ref.kind === "recipe") {
    if (blank(ref.recipeId)) return err("invalid-ref");
    if (typeof ref.servings !== "number" || !Number.isFinite(ref.servings) || !(ref.servings > 0)) return err("invalid-servings");
    return ok(Object.freeze({ kind: "recipe", recipeId: ref.recipeId, servings: ref.servings }));
  }
  if (ref.kind === "free") {
    const free = createFreeIntake(ref.free);
    return free.ok ? ok(Object.freeze({ kind: "free", free: free.value })) : free;
  }
  return err("invalid-ref");
}

export function createPlanItem(input: PlanItemInput): Result<PlanItem, PlanError> {
  if (blank(input.id)) return err("invalid-id");
  if (!isIsoDate(input.day)) return err("invalid-day");
  if (blank(input.slot)) return err("invalid-slot");
  const ref = createPlanRef(input.ref);
  if (!ref.ok) return ref;
  return ok(Object.freeze({
    id: input.id,
    day: input.day,
    slot: input.slot.trim(),
    ref: ref.value,
    ...(input.locked === undefined ? {} : { locked: input.locked }),
    ...(input.skipped === true ? { skipped: true } : {}),
  }));
}

/** The plan that is still to be eaten: without the entries the person skipped. «Planned» in a gap, a share or a reservation means this. */
export function activePlan(items: readonly PlanItem[]): readonly PlanItem[] {
  return items.filter((i) => i.skipped !== true);
}

// ---------------------------------------------------------------------------------------------
// Nutrients and cost of one item
// ---------------------------------------------------------------------------------------------

function foodNutrients(food: Food, quantity: Quantity): Result<NutrientAmounts, PlanError> {
  const amounts = nutrientsOf(food, quantity);
  if (amounts.ok) return amounts;
  return err(amounts.error === "conversion-required" ? "conversion-required" : "out-of-range");
}

/**
 * Nutrients of one plan entry. For a recipe the ingredients are added and scaled by `servings / recipe.servings`.
 * A nutrient that any ingredient lacks stays unknown (`null`) for the whole entry: a partial sum is never passed off as complete.
 */
export function planItemNutrients(
  item: PlanItem,
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
): Result<NutrientAmounts, PlanError> {
  const ref = item.ref;
  if (ref.kind === "food") {
    const food = foods.get(ref.foodId);
    if (food === undefined) return err("unknown-food");
    return foodNutrients(food, ref.quantity);
  }
  if (ref.kind === "free") return ok(freeNutrients(ref.free));
  const recipe = recipes.get(ref.recipeId);
  if (recipe === undefined) return err("unknown-recipe");
  const parts: NutrientAmounts[] = [];
  for (const ingredient of recipe.ingredients) {
    const food = foods.get(ingredient.foodId);
    if (food === undefined) return err("unknown-food");
    const amounts = foodNutrients(food, ingredient.quantity);
    if (!amounts.ok) return amounts;
    parts.push(amounts.value);
  }
  const whole = Object.fromEntries(NUTRIENT_KEYS.map((key) => {
    let total = 0;
    for (const part of parts) {
      const v = part[key];
      if (v === null) return [key, null] as const;
      total += v;
    }
    return [key, total] as const;
  })) as NutrientAmounts;
  const scaled = scaleNutrients(whole, ref.servings / recipe.servings);
  for (const key of NUTRIENT_KEYS) {
    const v = scaled[key];
    if (v !== null && !Number.isFinite(v)) return err("out-of-range");
  }
  return ok(scaled);
}

export type PlanItemCost = Readonly<{
  /** Cost of the priced part; `null` when nothing has a price. */
  cost: Cost | null;
  /** Food ids without a price: the cost above does not include them. */
  missingPrice: readonly string[];
}>;

/** Same rule as `recipeCost`: only priced ingredients count, an unpriced one is listed and never free. */
export function planItemCost(
  item: PlanItem,
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
  prices: ReadonlyMap<string, Price>,
): Result<PlanItemCost, PlanError> {
  const ref = item.ref;
  // A treat has no price: its cost is unknown, and `totalsOf` marks the cost of the day as a lower bound.
  if (ref.kind === "free") return ok({ cost: null, missingPrice: [] });
  if (ref.kind === "food") {
    const food = foods.get(ref.foodId);
    if (food === undefined) return err("unknown-food");
    const price = prices.get(ref.foodId);
    if (price === undefined) return ok({ cost: null, missingPrice: [ref.foodId] });
    const conversion = conversionFor(food, ref.quantity.unit) ?? conversionFor(food, price.per.unit);
    const cost = costOf(price, ref.quantity, conversion);
    if (!cost.ok) return err(cost.error === "conversion-required" ? "conversion-required" : "out-of-range");
    return ok({ cost: cost.value, missingPrice: [] });
  }
  const recipe = recipes.get(ref.recipeId);
  if (recipe === undefined) return err("unknown-recipe");
  const whole = recipeCost(recipe, foods, prices);
  if (!whole.ok) {
    if (whole.error === "unknown-food") return err("unknown-food");
    if (whole.error === "conversion-required") return err("conversion-required");
    if (whole.error === "currency-mismatch") return err("currency-mismatch");
    return err("out-of-range");
  }
  if (whole.value.cost === null) return ok({ cost: null, missingPrice: whole.value.missingPrice });
  const money = scaleMoney(whole.value.cost.money, ref.servings, recipe.servings);
  if (!money.ok) return err("out-of-range");
  return ok({ cost: { money: money.value, estimated: whole.value.cost.estimated }, missingPrice: whole.value.missingPrice });
}

// ---------------------------------------------------------------------------------------------
// Totals
// ---------------------------------------------------------------------------------------------

export type PlanTotals = Readonly<{
  nutrients: NutrientTotals;
  /** Cost of the priced parts; `null` when there are no prices (or none given). */
  cost: Cost | null;
  /** True when some planned food has no price: the cost is a lower bound. Always false when no prices are given. */
  partialCost: boolean;
  items: number;
}>;

export type DayTotals = PlanTotals & Readonly<{ day: IsoDate }>;

export type WeekTotals = Readonly<{
  /** The seven days from Monday, in order. */
  days: readonly DayTotals[];
  total: PlanTotals;
}>;

/**
 * The pieces a plan entry adds to a total: one for a food, one per ingredient (scaled to the servings planned) for a recipe.
 * Working on the ingredients, like `recipeNutrients`, an ingredient without a datum lowers the coverage of that nutrient
 * and the known parts still count: the whole entry is not blanked.
 */
function planItemParts(
  item: PlanItem,
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
): Result<readonly NutrientAmounts[], PlanError> {
  const ref = item.ref;
  if (ref.kind === "food") {
    const amounts = planItemNutrients(item, foods, recipes);
    return amounts.ok ? ok([amounts.value]) : amounts;
  }
  if (ref.kind === "free") return ok([freeNutrients(ref.free)]);
  const recipe = recipes.get(ref.recipeId);
  if (recipe === undefined) return err("unknown-recipe");
  const factor = ref.servings / recipe.servings;
  const parts: NutrientAmounts[] = [];
  for (const ingredient of recipe.ingredients) {
    const food = foods.get(ingredient.foodId);
    if (food === undefined) return err("unknown-food");
    const amounts = foodNutrients(food, ingredient.quantity);
    if (!amounts.ok) return amounts;
    const scaled = scaleNutrients(amounts.value, factor);
    for (const key of NUTRIENT_KEYS) {
      const v = scaled[key];
      if (v !== null && !Number.isFinite(v)) return err("out-of-range");
    }
    parts.push(scaled);
  }
  return ok(parts);
}

function totalsOf(
  items: readonly PlanItem[],
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
  prices: ReadonlyMap<string, Price> | undefined,
  extra: readonly NutrientAmounts[] = [],
): Result<PlanTotals, PlanError> {
  const parts: NutrientAmounts[] = [...extra];
  const costs: Cost[] = [];
  let currency: Currency | null = null;
  let partialCost = false;
  for (const item of items) {
    const pieces = planItemParts(item, foods, recipes);
    if (!pieces.ok) return pieces;
    parts.push(...pieces.value);
    if (prices === undefined) continue;
    if (item.ref.kind === "free") {
      partialCost = true;
      continue;
    }
    const cost = planItemCost(item, foods, recipes, prices);
    if (!cost.ok) return cost;
    if (cost.value.missingPrice.length > 0) partialCost = true;
    if (cost.value.cost === null) continue;
    currency ??= cost.value.cost.money.currency;
    if (cost.value.cost.money.currency !== currency) return err("currency-mismatch");
    costs.push(cost.value.cost);
  }
  let cost: Cost | null = null;
  if (currency !== null) {
    const sum = sumCosts(costs, currency);
    if (!sum.ok) return err(sum.error === "currency-mismatch" ? "currency-mismatch" : "out-of-range");
    cost = sum.value;
  }
  // An extra part (free energy eaten) has no price: the cost of a day that has one is a lower bound.
  return ok({ nutrients: sumNutrients(parts), cost, partialCost: partialCost || (prices !== undefined && extra.length > 0), items: items.length + extra.length });
}

/** `extra` are parts that are not foods of the app (free energy in the meal log): they count in the nutrients, the item count and make the cost partial. */
export function dayTotals(
  items: readonly PlanItem[],
  day: IsoDate,
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
  prices?: ReadonlyMap<string, Price>,
  extra: readonly NutrientAmounts[] = [],
): Result<DayTotals, PlanError> {
  const totals = totalsOf(items.filter((i) => i.day === day), foods, recipes, prices, extra);
  return totals.ok ? ok({ ...totals.value, day }) : totals;
}

/** What a day carries as planned treats: declared, never folded silently into the foods. */
export type DayTreat = Readonly<{
  /** Treats planned that day. */
  items: number;
  /** Their energy, already included in `dayTotals` and so in the comparison with the limits. */
  kcal: number;
  /** True when at least one treat has a macro the person did not give: those macros of the day are a lower bound. */
  macrosUnknown: boolean;
}>;

/** The treats planned on `day`, or `null` when there are none (no treat is not a treat of 0 kcal). */
export function dayTreat(items: readonly PlanItem[], day: IsoDate): DayTreat | null {
  let count = 0;
  let kcal = 0;
  let macrosUnknown = false;
  for (const item of items) {
    if (item.day !== day || item.ref.kind !== "free") continue;
    const free = item.ref.free;
    count += 1;
    kcal += free.kcal;
    if (free.protein === null || free.carbs === null || free.fat === null) macrosUnknown = true;
  }
  return count === 0 ? null : { items: count, kcal, macrosUnknown };
}

export function weekTotals(
  items: readonly PlanItem[],
  startDay: IsoDate,
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
  prices?: ReadonlyMap<string, Price>,
): Result<WeekTotals, PlanError> {
  if (!isMonday(startDay)) return err("not-monday");
  const days: DayTotals[] = [];
  for (let i = 0; i < 7; i += 1) {
    const totals = dayTotals(items, addDays(startDay, i), foods, recipes, prices);
    if (!totals.ok) return totals;
    days.push(totals.value);
  }
  const end = addDays(startDay, 6);
  const total = totalsOf(items.filter((i) => i.day >= startDay && i.day <= end), foods, recipes, prices);
  return total.ok ? ok({ days, total: total.value }) : total;
}

// ---------------------------------------------------------------------------------------------
// Targets
// ---------------------------------------------------------------------------------------------

export type NutrientTarget = Readonly<{ min?: number; max?: number }>;
export type TargetStatus = "under" | "ok" | "over" | "unknown";

export type TargetOptions = Readonly<{
  /** Relative margin above `max` before a nutrient counts as over (0.05 = 5%). A parameter, not a physiological coefficient. */
  tolerance: number;
  /** Below this coverage the total is a poor lower bound: no verdict is given. */
  minimumCoverage: number;
}>;

/**
 * One verdict per nutrient that has a target. A poorly covered total is `unknown`, never `ok` or `over`:
 * missing data would otherwise look like a good or bad day.
 */
export function compareToTargets(
  totals: NutrientTotals,
  targets: Partial<Record<NutrientKey, NutrientTarget>>,
  options: TargetOptions,
): Partial<Record<NutrientKey, TargetStatus>> {
  const out: Partial<Record<NutrientKey, TargetStatus>> = {};
  for (const key of NUTRIENT_KEYS) {
    const target = targets[key];
    if (target === undefined) continue;
    const { total, coverage } = totals[key];
    if (!(coverage >= options.minimumCoverage)) {
      out[key] = "unknown";
    } else if (target.min !== undefined && total < target.min) {
      out[key] = "under";
    } else if (target.max !== undefined && total > target.max * (1 + options.tolerance)) {
      out[key] = "over";
    } else {
      out[key] = "ok";
    }
  }
  return out;
}

/** How far a nutrient is from its target, for showing it: `amount` is positive above `max`, negative below `min`, 0 when inside, `null` when unknown. */
export type TargetDelta = Readonly<{ status: TargetStatus; amount: number | null; percent: number | null }>;

/**
 * The verdict of `compareToTargets` plus how much over or under, so the planner can say «+230 kcal» and not only paint a day red.
 * `percent` is relative to the bound that was crossed (fraction, 0.1 = 10%). The verdict itself is never recomputed here.
 */
export function targetDeltas(
  totals: NutrientTotals,
  targets: Partial<Record<NutrientKey, NutrientTarget>>,
  options: TargetOptions,
): Partial<Record<NutrientKey, TargetDelta>> {
  const verdicts = compareToTargets(totals, targets, options);
  const out: Partial<Record<NutrientKey, TargetDelta>> = {};
  for (const key of NUTRIENT_KEYS) {
    const status = verdicts[key];
    const target = targets[key];
    if (status === undefined || target === undefined) continue;
    const total = totals[key].total;
    if (status === "unknown") out[key] = { status, amount: null, percent: null };
    else if (target.max !== undefined && total > target.max) out[key] = { status, amount: total - target.max, percent: target.max > 0 ? (total - target.max) / target.max : null };
    else if (target.min !== undefined && total < target.min) out[key] = { status, amount: total - target.min, percent: target.min > 0 ? (total - target.min) / target.min : null };
    else out[key] = { status, amount: 0, percent: 0 };
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Operations: always return a new array, never change the input
// ---------------------------------------------------------------------------------------------

/** Copies `source` (ids from `newIds`, days from `place`, never locked) after `existing`. Shared with the week templates. */
export function copiesOf(
  source: readonly PlanItem[],
  newIds: readonly string[],
  existing: readonly PlanItem[],
  place: (item: PlanItem) => IsoDate,
): Result<readonly PlanItem[], PlanError> {
  if (newIds.length < source.length) return err("missing-ids");
  const used = new Set(existing.map((i) => i.id));
  const copies: PlanItem[] = [];
  for (let i = 0; i < source.length; i += 1) {
    const original = source[i];
    const id = newIds[i];
    if (original === undefined || id === undefined) return err("missing-ids");
    if (blank(id)) return err("invalid-id");
    if (used.has(id)) return err("duplicate-id");
    used.add(id);
    // A copy is a fresh intention: it is not locked even if the original is.
    copies.push(Object.freeze({ id, day: place(original), slot: original.slot, ref: original.ref }));
  }
  return ok([...existing, ...copies]);
}

/** Copies the items of `from` onto `to`, in order, with the ids given. Items already on `to` stay. Copies are not locked. */
export function copyDay(
  items: readonly PlanItem[],
  from: IsoDate,
  to: IsoDate,
  newIds: readonly string[],
): Result<readonly PlanItem[], PlanError> {
  if (from === to) return err("same-day");
  return copiesOf(items.filter((i) => i.day === from), newIds, items, () => to);
}

export function moveItem(
  items: readonly PlanItem[],
  itemId: string,
  toDay: IsoDate,
  toSlot: string,
): Result<readonly PlanItem[], PlanError> {
  if (!isIsoDate(toDay)) return err("invalid-day");
  if (blank(toSlot)) return err("invalid-slot");
  const target = items.find((i) => i.id === itemId);
  if (target === undefined) return err("unknown-item");
  if (target.locked === true) return err("locked");
  return ok(items.map((i) => (i === target ? Object.freeze({ ...i, day: toDay, slot: toSlot.trim() }) : i)));
}

/** Moves the unlocked items of `from` to `to`, keeping their slots (what dragging one day onto another does). Locked items stay where they are. */
export function moveMealDay(items: readonly PlanItem[], from: IsoDate, to: IsoDate): Result<readonly PlanItem[], PlanError> {
  if (!isIsoDate(from) || !isIsoDate(to)) return err("invalid-day");
  if (from === to) return err("same-day");
  return ok(items.map((i) => (i.day === from && i.locked !== true ? Object.freeze({ ...i, day: to }) : i)));
}

/** Swaps the contents of two days. If any item of either day is locked nothing moves. */
export function swapMealDays(items: readonly PlanItem[], dayA: IsoDate, dayB: IsoDate): Result<readonly PlanItem[], PlanError> {
  if (!isIsoDate(dayA) || !isIsoDate(dayB)) return err("invalid-day");
  if (dayA === dayB) return err("same-day");
  const involved = items.filter((i) => i.day === dayA || i.day === dayB);
  if (involved.some((i) => i.locked === true)) return err("locked");
  return ok(items.map((i) => (i.day === dayA ? Object.freeze({ ...i, day: dayB }) : i.day === dayB ? Object.freeze({ ...i, day: dayA }) : i)));
}

/** Swaps two meals of the same day. If any involved item is locked nothing moves. */
export function swapSlots(
  items: readonly PlanItem[],
  day: IsoDate,
  slotA: string,
  slotB: string,
): Result<readonly PlanItem[], PlanError> {
  if (blank(slotA) || blank(slotB)) return err("invalid-slot");
  const involved = items.filter((i) => i.day === day && (i.slot === slotA || i.slot === slotB));
  if (involved.some((i) => i.locked === true)) return err("locked");
  return ok(items.map((i) => {
    if (!involved.includes(i)) return i;
    return Object.freeze({ ...i, slot: i.slot === slotA ? slotB : slotA });
  }));
}

/** One meal of the plan: a day and the label of the meal. */
export type MealPlace = Readonly<{ day: IsoDate; slot: string }>;

/**
 * Swaps the contents of two meals, on the same day or on different days and with any two labels (dinner on Monday with lunch on
 * Thursday). Items keep their ids; only their day and meal change. An empty meal is a valid side: its partner just moves.
 * If any item of either meal is locked nothing moves.
 */
export function swapMeals(items: readonly PlanItem[], a: MealPlace, b: MealPlace): Result<readonly PlanItem[], PlanError> {
  if (!isIsoDate(a.day) || !isIsoDate(b.day)) return err("invalid-day");
  if (blank(a.slot) || blank(b.slot)) return err("invalid-slot");
  const slotA = a.slot.trim();
  const slotB = b.slot.trim();
  if (a.day === b.day && slotA === slotB) return err("same-meal");
  const inA = (i: PlanItem): boolean => i.day === a.day && i.slot === slotA;
  const inB = (i: PlanItem): boolean => i.day === b.day && i.slot === slotB;
  if (items.some((i) => (inA(i) || inB(i)) && i.locked === true)) return err("locked");
  return ok(items.map((i) => (inA(i) ? Object.freeze({ ...i, day: b.day, slot: slotB }) : inB(i) ? Object.freeze({ ...i, day: a.day, slot: slotA }) : i)));
}

/** Removes the unlocked items of one day, except the `protectedIds` (for the screen: what was already eaten is a fact and stays). */
export function clearDay(items: readonly PlanItem[], day: IsoDate, protectedIds: ReadonlySet<string> = new Set()): readonly PlanItem[] {
  return items.filter((i) => i.day !== day || i.locked === true || protectedIds.has(i.id));
}

/**
 * Empties one meal in one step: the unlocked items of the meal go, the locked ones and the `protectedIds` stay. `kept` lists the items of
 * the meal that stayed, so the screen can say so instead of dropping them in silence.
 */
export function clearMeal(items: readonly PlanItem[], place: MealPlace, protectedIds: ReadonlySet<string> = new Set()): Readonly<{ items: readonly PlanItem[]; kept: readonly PlanItem[] }> {
  const inMeal = (i: PlanItem): boolean => i.day === place.day && i.slot === place.slot;
  const stays = (i: PlanItem): boolean => i.locked === true || protectedIds.has(i.id);
  return { items: items.filter((i) => !inMeal(i) || stays(i)), kept: items.filter((i) => inMeal(i) && stays(i)) };
}

/** Removes the unlocked items from `from` to `to`, both included. */
export function clearRange(items: readonly PlanItem[], from: IsoDate, to: IsoDate): readonly PlanItem[] {
  return items.filter((i) => i.day < from || i.day > to || i.locked === true);
}

/** Copies the week starting `fromMonday` onto the week starting `toMonday`, weekday by weekday. */
export function repeatWeek(
  items: readonly PlanItem[],
  fromMonday: IsoDate,
  toMonday: IsoDate,
  newIds: readonly string[],
): Result<readonly PlanItem[], PlanError> {
  if (!isMonday(fromMonday) || !isMonday(toMonday)) return err("not-monday");
  if (fromMonday === toMonday) return err("same-week");
  const end = addDays(fromMonday, 6);
  const offset = toDayNumber(toMonday) - toDayNumber(fromMonday);
  return copiesOf(
    items.filter((i) => i.day >= fromMonday && i.day <= end),
    newIds,
    items,
    (item) => addDays(item.day, offset),
  );
}

// ---------------------------------------------------------------------------------------------
// Bridge to the stock projection
// ---------------------------------------------------------------------------------------------

/**
 * One planned consumption per ingredient, ready for `projectFood` / `shoppingNeeds`.
 * Id is `${item.id}:${foodId}`; `fulfilled` maps a plan item id to the real consumption movement that ate it.
 * Fails (rather than silently dropping an entry) if a recipe is unknown.
 */
export function toPlannedConsumption(
  items: readonly PlanItem[],
  recipes: ReadonlyMap<string, Recipe>,
  fulfilled: ReadonlyMap<string, string>,
): Result<readonly PlannedConsumption[], PlanError> {
  const out: PlannedConsumption[] = [];
  // A skipped meal is not going to be eaten: it reserves nothing.
  for (const item of activePlan(items)) {
    const by = fulfilled.get(item.id);
    const fulfilment = by === undefined ? {} : { fulfilledBy: by };
    const ref = item.ref;
    // A treat reserves nothing: it is not a food of the pantry.
    if (ref.kind === "free") continue;
    if (ref.kind === "food") {
      out.push({ id: `${item.id}:${ref.foodId}`, foodId: ref.foodId, day: item.day, quantity: ref.quantity, ...fulfilment });
      continue;
    }
    const recipe = recipes.get(ref.recipeId);
    if (recipe === undefined) return err("unknown-recipe");
    const factor = ref.servings / recipe.servings;
    for (const ingredient of recipe.ingredients) {
      const quantity = scaleQuantity(ingredient.quantity, factor);
      if (!quantity.ok) return err("out-of-range");
      out.push({ id: `${item.id}:${ingredient.foodId}`, foodId: ingredient.foodId, day: item.day, quantity: quantity.value, ...fulfilment });
    }
  }
  return ok(out);
}
