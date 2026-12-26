import { NUTRITION_TARGET_KEYS, type FoodMarkSets, type NutritionLimits, type NutritionTargetKey } from "@sinew/data";
import {
  addDays,
  lastDays,
  usualAt,
  mondayOf,
  addQuantities,
  activePlan,
  createPlanItem,
  createQuantity,
  dayTotals,
  dayTreat,
  err,
  logDayTotals,
  ok,
  planItemCost,
  planItemNutrients,
  targetDeltas,
  toPlannedConsumption,
  type DayTreat,
  type Food,
  type IsoDate,
  type MealLogEntry,
  type Money,
  type Price,
  type NutrientKey,
  type NutrientTotal,
  type PlanError,
  type PlanItem,
  type PlanRef,
  type Quantity,
  type Recipe,
  type Result,
  type StockMovement,
  type TargetDelta,
  type TargetOptions,
} from "@sinew/domain";
import type { OtherMeal } from "./actions";
import { slotsNear } from "./slotAt";

/*
  The model of the Meal Plan screen. It is a PURE view: it reads the plan, the meal log, the foods and the recipes and works out,
  for each day, what is planned, what was eaten and how far the plan is from the person's limits, by calling the functions of
  `@sinew/domain`. It never writes and nothing it returns is stored. A row that cannot be calculated becomes a flag on its line
  and is left out of the totals; every other row still counts.
*/

/** Below this share of known data a total gets no verdict («dato mancante»). An engineering choice, stated on screen. */
export const MIN_COVERAGE = 0.8;
/** How far above a maximum a day may go before it counts as over (5 %). A parameter, not a physiological coefficient. */
export const TOLERANCE = 0.05;
export const TARGET_OPTIONS: TargetOptions = { tolerance: TOLERANCE, minimumCoverage: MIN_COVERAGE };

/** The meals offered when a day is empty. A plan may use other labels: they are listed after these. */
export const DEFAULT_SLOTS = ["breakfast", "lunch", "dinner", "snack"] as const;

export interface Data {
  readonly foods: ReadonlyMap<string, Food>;
  readonly recipes: ReadonlyMap<string, Recipe>;
  readonly plan: readonly PlanItem[];
  readonly log: readonly MealLogEntry[];
  /** The current price of each food that has one. A food without a price is NOT free: its cost is unknown. */
  readonly prices: ReadonlyMap<string, Price>;
  /** The stock movements, so that the filling can prefer what is at home. Absent: nothing is known about the pantry. */
  readonly movements?: readonly StockMovement[];
  /** The foods and recipes the person marked as favourite or excluded. Absent: none is marked. */
  readonly marks?: FoodMarkSets;
}

/**
 * What a meal, a day or an entry costs by the recorded prices. `partial`: some of it has no price, so the amount is a lower bound;
 * `estimated`: some price was not confirmed. `null` (not zero) when nothing has a price.
 */
export interface CostFigure {
  readonly money: Money;
  readonly partial: boolean;
  readonly estimated: boolean;
}

/** One amount of a nutrient: `partial` when some of what is planned has no datum, so the number is a lower bound. */
export interface Figure {
  readonly amount: number;
  readonly partial: boolean;
}
export type Figures = Readonly<Record<NutritionTargetKey, Figure | null>>;

const NONE: Figures = { kcal: null, protein: null, carbs: null, fat: null };

/** `null` when nothing is planned (not zero), and a lower bound when the data is incomplete. */
function figureOf(total: NutrientTotal, items: number): Figure | null {
  if (items === 0) return null;
  // Nothing that was counted has this datum: the sum of nothing known is not «0, at least», it is unknown.
  if (total.coverage === 0) return null;
  return { amount: total.total, partial: total.coverage < 1 };
}

export interface Line {
  readonly item: PlanItem;
  readonly name: string;
  readonly ref: PlanRef;
  /** Unknown is `null`, never 0. */
  readonly kcal: number | null;
  readonly protein: number | null;
  readonly carbs: number | null;
  readonly fat: number | null;
  readonly eaten: boolean;
  /** Planned but not going to be eaten: shown struck through and said in words; it is out of the totals, the gap and the adherence. */
  readonly skipped: boolean;
  /** What was really eaten when it differs from `ref` (150 g eaten of 200 g planned); `null` when it is as planned or not eaten. */
  readonly eatenAs: PlanRef | null;
  /** What it costs by the recorded prices; `null` when none of it has a price. */
  readonly cost: CostFigure | null;
  /** Why this line is not in the totals; `null` when it is. */
  readonly problem: PlanError | null;
}

export interface SlotModel {
  readonly slot: string;
  readonly lines: readonly Line[];
  readonly totals: Figures;
  readonly cost: CostFigure | null;
}

export interface DayModel {
  readonly day: IsoDate;
  readonly slots: readonly SlotModel[];
  readonly items: number;
  /** The entries still to be eaten (`items` without the skipped): what the plan and its gap are made of. */
  readonly active: number;
  readonly planned: Figures;
  /** The cost of the plan for the day, by the recorded prices. */
  readonly cost: CostFigure | null;
  /** What was eaten; `null` when nothing was logged that day (not a day of zero). */
  readonly consumed: Figures | null;
  /** How far the PLAN is from the limits; empty when nothing is planned or there are no limits. */
  readonly deltas: Partial<Record<NutritionTargetKey, TargetDelta>>;
  /** How far what was EATEN is from the limits; empty when nothing was logged that day or there are no limits. */
  readonly eatenDeltas: Partial<Record<NutritionTargetKey, TargetDelta>>;
  /** The share (0..1) of each total whose data is known, for the plan and for what was eaten; shown next to «dato mancante». */
  readonly coverage: Readonly<{ planned: Partial<Record<NutritionTargetKey, number>>; eaten: Partial<Record<NutritionTargetKey, number>> }>;
  /** Lines that could not be calculated. */
  readonly problems: readonly Line[];
  /** What was eaten outside the plan that day: a food or recipe nobody planned, or free energy. */
  readonly offPlan: readonly OffPlanLine[];
  /** The treats planned that day, declared; `null` when there are none. Their kcal are already in `planned` and in `deltas`. */
  readonly treat: DayTreat | null;
}

/** One thing eaten outside the plan. */
export interface OffPlanLine {
  readonly entry: MealLogEntry;
  /** The food or recipe, or what the person called free energy; `""` when there is no name. */
  readonly name: string;
  /** Unknown is `null`, never 0. */
  readonly kcal: number | null;
}

/**
 * The name of a food or recipe, or the label of a treat; `""` when there is none (an unlabelled treat, a food that is gone):
 * the screen says what to call it, because the model has no language.
 */
export function nameOfRef(ref: PlanRef, data: Data): string {
  if (ref.kind === "free") return ref.free.label ?? "";
  return (ref.kind === "food" ? data.foods.get(ref.foodId)?.name : data.recipes.get(ref.recipeId)?.name) ?? "";
}

function offPlanOf(day: IsoDate, data: Data): readonly OffPlanLine[] {
  const lines: OffPlanLine[] = [];
  for (const entry of data.log) {
    if (entry.day !== day || entry.plannedItemId !== undefined) continue;
    if (entry.free !== undefined) {
      lines.push({ entry, name: entry.free.label ?? "", kcal: entry.free.kcal });
      continue;
    }
    const ref = entry.ref;
    const name = nameOfRef(ref, data);
    const nutrients = planItemNutrients({ id: entry.id, day: entry.day, slot: entry.slot, ref }, data.foods, data.recipes);
    lines.push({ entry, name, kcal: nutrients.ok ? nutrients.value.kcal : null });
  }
  return lines;
}

function lineOf(item: PlanItem, data: Data, eaten: ReadonlyMap<string, MealLogEntry>): Line {
  const ref = item.ref;
  const entry = eaten.get(item.id);
  const eatenAs: PlanRef | null =
    entry?.ref !== undefined
      ? JSON.stringify(entry.ref) !== JSON.stringify(ref) ? entry.ref : null
      : entry?.free !== undefined && ref.kind === "free" && JSON.stringify(entry.free) !== JSON.stringify(ref.free) ? { kind: "free", free: entry.free } : null;
  const name = nameOfRef(ref, data);
  const priced = planItemCost(item, data.foods, data.recipes, data.prices);
  const cost: CostFigure | null = priced.ok && priced.value.cost !== null ? { money: priced.value.cost.money, partial: priced.value.missingPrice.length > 0, estimated: priced.value.cost.estimated } : null;
  const nutrients = planItemNutrients(item, data.foods, data.recipes);
  if (!nutrients.ok) return { item, name, ref, kcal: null, protein: null, carbs: null, fat: null, eaten: entry !== undefined, skipped: item.skipped === true, eatenAs, cost, problem: nutrients.error };
  const n = nutrients.value;
  return { item, name, ref, kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat, eaten: entry !== undefined, skipped: item.skipped === true, eatenAs, cost, problem: null };
}

/** The cost of some entries of one day; `null` when there are none or none has a price (or the prices mix currencies: no total is made up). */
function costOf(items: readonly PlanItem[], day: IsoDate, data: Data): CostFigure | null {
  if (items.length === 0) return null;
  const totals = dayTotals(items, day, data.foods, data.recipes, data.prices);
  if (!totals.ok || totals.value.cost === null) return null;
  return { money: totals.value.cost.money, partial: totals.value.partialCost, estimated: totals.value.cost.estimated };
}

function coverageOf(n: Readonly<Record<NutritionTargetKey, NutrientTotal>>): Partial<Record<NutritionTargetKey, number>> {
  const out: Partial<Record<NutritionTargetKey, number>> = {};
  for (const key of NUTRITION_TARGET_KEYS) out[key] = n[key].coverage;
  return out;
}

function figuresOf(items: readonly PlanItem[], day: IsoDate, data: Data): Figures {
  const totals = dayTotals(items, day, data.foods, data.recipes);
  if (!totals.ok) return NONE;
  const n = totals.value.nutrients;
  return { kcal: figureOf(n.kcal, items.length), protein: figureOf(n.protein, items.length), carbs: figureOf(n.carbs, items.length), fat: figureOf(n.fat, items.length) };
}

/** The meals of a day in a fixed order: the usual ones first (shown even when empty), then any other label in the order found. */
export function slotsOf(items: readonly PlanItem[]): readonly string[] {
  const extra: string[] = [];
  for (const item of items) if (!(DEFAULT_SLOTS as readonly string[]).includes(item.slot) && !extra.includes(item.slot)) extra.push(item.slot);
  return [...DEFAULT_SLOTS, ...extra];
}

export function buildDay(day: IsoDate, data: Data, targets: NutritionLimits, extraSlots: readonly string[] = []): DayModel {
  const eaten = new Map(data.log.flatMap((e): [string, MealLogEntry][] => (e.plannedItemId === undefined ? [] : [[e.plannedItemId, e]])));
  const ofDay = data.plan.filter((i) => i.day === day);
  const lines = ofDay.map((item) => lineOf(item, data, eaten));
  // What is skipped is not planned any more as far as totals and gaps go; it stays in `lines` to be shown.
  const usable = activePlan(ofDay).filter((item) => lines.find((l) => l.item === item)?.problem === null);
  const names = [...slotsOf(data.plan.filter((i) => i.day === day)), ...extraSlots.filter((s) => !slotsOf(ofDay).includes(s))];
  const slots: SlotModel[] = names.map((slot) => ({
    slot,
    lines: lines.filter((l) => l.item.slot === slot),
    totals: figuresOf(usable.filter((i) => i.slot === slot), day, data),
    cost: costOf(usable.filter((i) => i.slot === slot), day, data),
  }));
  const planned = figuresOf(usable, day, data);
  const logged = data.log.filter((e) => e.day === day);
  let consumed: Figures | null = null;
  let eatenDeltas: Partial<Record<NutritionTargetKey, TargetDelta>> = {};
  let eatenCoverage: Partial<Record<NutritionTargetKey, number>> = {};
  if (logged.length > 0) {
    const totals = logDayTotals(logged, day, data.foods, data.recipes);
    if (totals.ok) {
      const n = totals.value.nutrients;
      eatenCoverage = coverageOf(n);
      if (Object.keys(targets).length > 0) eatenDeltas = targetDeltas(n, targets, TARGET_OPTIONS) as Partial<Record<NutritionTargetKey, TargetDelta>>;
      consumed = { kcal: figureOf(n.kcal, logged.length), protein: figureOf(n.protein, logged.length), carbs: figureOf(n.carbs, logged.length), fat: figureOf(n.fat, logged.length) };
    }
  }
  let deltas: Partial<Record<NutritionTargetKey, TargetDelta>> = {};
  let plannedCoverage: Partial<Record<NutritionTargetKey, number>> = {};
  if (usable.length > 0) {
    const totals = dayTotals(usable, day, data.foods, data.recipes);
    if (totals.ok) {
      plannedCoverage = coverageOf(totals.value.nutrients);
      if (Object.keys(targets).length > 0) deltas = targetDeltas(totals.value.nutrients, targets, TARGET_OPTIONS) as Partial<Record<NutritionTargetKey, TargetDelta>>;
    }
  }
  return { day, slots, items: ofDay.length, active: activePlan(ofDay).length, planned, cost: costOf(usable, day, data), consumed, deltas, eatenDeltas, coverage: { planned: plannedCoverage, eaten: eatenCoverage }, problems: lines.filter((l) => l.problem !== null), offPlan: offPlanOf(day, data), treat: dayTreat(usable, day) };
}

export function buildWeek(start: IsoDate, data: Data, targets: NutritionLimits): readonly DayModel[] {
  const monday = mondayOf(start);
  // The same meals on every row of the week, so the columns line up.
  const used = slotsOf(data.plan.filter((i) => i.day >= monday && i.day <= addDays(monday, 6)));
  return Array.from({ length: 7 }, (_, i) => buildDay(addDays(monday, i), data, targets, used));
}

/** The gap of a whole week: what its days add up to against seven times each limit, and how much of it is known (the least known day counts). */
export interface WeekGap {
  readonly deltas: Partial<Record<NutritionTargetKey, TargetDelta>>;
  readonly coverage: Partial<Record<NutritionTargetKey, number>>;
}

/**
 * The week as a whole: the plan's totals of the seven days against seven times the limits (SNW-824). A day with nothing planned adds
 * nothing and so pulls the week down, like the day view does for an empty day. `null` without limits or when nothing is planned.
 * The coverage of a nutrient is the lowest among the days that have meals: one day with missing data makes the week «dato mancante».
 */
export function weekGap(week: readonly DayModel[], targets: NutritionLimits): WeekGap | null {
  const planned = week.filter((d) => d.active > 0);
  if (planned.length === 0 || Object.keys(targets).length === 0) return null;
  const totals: Partial<Record<NutritionTargetKey, NutrientTotal>> = {};
  const scaled: NutritionLimits = {};
  const coverage: Partial<Record<NutritionTargetKey, number>> = {};
  for (const key of NUTRITION_TARGET_KEYS) {
    const target = targets[key];
    if (target === undefined) continue;
    const known = Math.min(...planned.map((d) => d.coverage.planned[key] ?? 0));
    coverage[key] = known;
    totals[key] = { total: week.reduce((sum, d) => sum + (d.planned[key]?.amount ?? 0), 0), coverage: known };
    scaled[key] = { ...(target.min === undefined ? {} : { min: target.min * 7 }), ...(target.max === undefined ? {} : { max: target.max * 7 }) };
  }
  const deltas = targetDeltas(totals as unknown as Parameters<typeof targetDeltas>[0], scaled, TARGET_OPTIONS) as Partial<Record<NutritionTargetKey, TargetDelta>>;
  return { deltas, coverage };
}

export { mondayOf };

/** What a limit shows: the domain's verdicts, plus «pending» for a minimum not reached on a day that is not over yet. */
export type ShownStatus = TargetDelta["status"] | "pending";
export interface ShownDelta {
  readonly status: ShownStatus;
  /** Positive above a maximum, negative below a minimum, 0 inside; `null` when unknown. */
  readonly amount: number | null;
}

/**
 * A day's limits in the order of `NUTRITION_TARGET_KEYS`, for showing as numbers and words. `open`: the day is not over (what is
 * eaten so far is below a minimum only because the day is not finished), so «under» becomes «pending», never a failure.
 */
export function deltaList(deltas: Partial<Record<NutritionTargetKey, TargetDelta>>, open = false): readonly { readonly key: NutritionTargetKey; readonly delta: ShownDelta }[] {
  const out: { key: NutritionTargetKey; delta: ShownDelta }[] = [];
  for (const key of NUTRITION_TARGET_KEYS) {
    const delta = deltas[key];
    if (delta !== undefined) out.push({ key, delta: { status: open && delta.status === "under" ? "pending" : delta.status, amount: delta.amount } });
  }
  return out;
}

/** True when two sets of limits read the same on screen (same limits, verdicts and amounts), so they are said once, not twice. */
export function sameGap(a: readonly { readonly key: NutritionTargetKey; readonly delta: ShownDelta }[], b: readonly { readonly key: NutritionTargetKey; readonly delta: ShownDelta }[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => {
    const y = b[i];
    return y !== undefined && x.key === y.key && x.delta.status === y.delta.status && (x.delta.amount === null ? y.delta.amount === null : y.delta.amount !== null && Math.abs(x.delta.amount - y.delta.amount) < 1e-9);
  });
}

export type Verdict = ShownStatus;

/**
 * The one word for a day against its limits: «over» if any limit is crossed upwards, else «under», else «pending» (a minimum not
 * reached on an open day), else «unknown» if a verdict is missing for lack of data, else «ok». `null` when there is nothing to compare.
 * A missing datum is never «ok»: unknown outranks ok.
 */
export function verdictOf(deltas: Partial<Record<NutritionTargetKey, TargetDelta>>, open = false): Verdict | null {
  const list = deltaList(deltas, open);
  if (list.length === 0) return null;
  for (const status of ["over", "under", "pending", "unknown"] as const) if (list.some(({ delta }) => delta.status === status)) return status;
  return "ok";
}

export function isNutrientKey(key: NutrientKey): key is NutritionTargetKey {
  return (NUTRITION_TARGET_KEYS as readonly string[]).includes(key);
}

// ---------------------------------------------------------------------------------------------
// Editing: pure functions over the list of plan items, and the difference between two lists
// ---------------------------------------------------------------------------------------------

/** What the person did, as data: the screen words it («Annulla: sposta lun → dom») from this, in the chosen language. */
export type Action =
  | { readonly kind: "move-day"; readonly from: IsoDate; readonly to: IsoDate }
  | { readonly kind: "swap-days"; readonly a: IsoDate; readonly b: IsoDate }
  | { readonly kind: "swap-meals"; readonly a: { readonly day: IsoDate; readonly slot: string }; readonly b: { readonly day: IsoDate; readonly slot: string } }
  | { readonly kind: "copy-day"; readonly from: IsoDate; readonly to: IsoDate }
  | { readonly kind: "fill"; readonly count: number }
  | { readonly kind: "template"; readonly name: string }
  | { readonly kind: "lock"; readonly name: string; readonly locked: boolean }
  | { readonly kind: "skip"; readonly name: string; readonly skipped: boolean }
  | { readonly kind: "paste"; readonly to: { readonly day: IsoDate; readonly slot: string } }
  | { readonly kind: "paste-day"; readonly to: IsoDate }
  | { readonly kind: "clear-meal"; readonly where: { readonly day: IsoDate; readonly slot: string } }
  | { readonly kind: "clear-day"; readonly day: IsoDate }
  | { readonly kind: "add"; readonly name: string }
  | { readonly kind: "remove"; readonly name: string }
  | { readonly kind: "quantity"; readonly name: string }
  | { readonly kind: "swap"; readonly name: string }
  | { readonly kind: "move-item"; readonly name: string; readonly day: IsoDate; readonly slot: string };

/** One ingredient of a recipe made from a meal. */
export interface MealIngredient {
  readonly foodId: string;
  readonly quantity: Quantity;
}

/**
 * The foods of one meal of the plan as the ingredients of a recipe: a recipe in the meal is opened into its own ingredients
 * (scaled to the servings planned), the same food in the same unit is added up, a treat has no food and is left out. The order is
 * the order of the plan. `null` when the meal has no food at all.
 */
export function mealIngredients(plan: readonly PlanItem[], place: { readonly day: IsoDate; readonly slot: string }, recipes: ReadonlyMap<string, Recipe>): readonly MealIngredient[] | null {
  const items = plan.filter((i) => i.day === place.day && i.slot === place.slot);
  const planned = toPlannedConsumption(items, recipes, new Map());
  if (!planned.ok) return null;
  const rows = new Map<string, MealIngredient>();
  for (const p of planned.value) {
    const key = `${p.foodId}|${p.quantity.unit}`;
    const before = rows.get(key);
    if (before === undefined) {
      rows.set(key, { foodId: p.foodId, quantity: p.quantity });
      continue;
    }
    const sum = addQuantities(before.quantity, p.quantity);
    if (sum.ok) rows.set(key, { foodId: p.foodId, quantity: sum.value });
  }
  return rows.size === 0 ? null : [...rows.values()];
}

export function addItem(items: readonly PlanItem[], input: { readonly id: string; readonly day: IsoDate; readonly slot: string; readonly ref: PlanRef }): Result<readonly PlanItem[], PlanError> {
  if (items.some((i) => i.id === input.id)) return err("duplicate-id");
  const made = createPlanItem(input);
  return made.ok ? ok([...items, made.value]) : made;
}

/** Adds ready-made items (a proposal that was accepted), checking each one like any other addition. */
export function addItems(items: readonly PlanItem[], added: readonly PlanItem[]): Result<readonly PlanItem[], PlanError> {
  let next = items;
  for (const item of added) {
    const result = addItem(next, { id: item.id, day: item.day, slot: item.slot, ref: item.ref });
    if (!result.ok) return result;
    next = result.value;
  }
  return ok(next);
}

/** The item without one of its optional flags: an unset flag leaves no trace (a record from before it existed reads the same). */
function without(item: PlanItem, flag: "locked" | "skipped"): PlanItem {
  const copy: { -readonly [K in keyof PlanItem]: PlanItem[K] } = { ...item };
  delete copy[flag];
  return copy;
}

/** Locks or unlocks one entry. A locked entry cannot be moved, swapped, removed or cleared; unlocking leaves no trace of the flag. */
export function setLocked(items: readonly PlanItem[], id: string, locked: boolean): Result<readonly PlanItem[], PlanError> {
  const target = items.find((i) => i.id === id);
  if (target === undefined) return err("unknown-item");
  const next: PlanItem = Object.freeze({ ...without(target, "locked"), ...(locked ? { locked: true } : {}) });
  return ok(items.map((i) => (i === target ? next : i)));
}

/**
 * Skips an entry (a meal planned and not eaten) or puts it back to be eaten; putting back leaves no trace of the flag. The screen
 * does not offer it for an entry already eaten: that is a fact, the person takes it back first.
 */
export function setSkipped(items: readonly PlanItem[], id: string, skipped: boolean): Result<readonly PlanItem[], PlanError> {
  const target = items.find((i) => i.id === id);
  if (target === undefined) return err("unknown-item");
  const next: PlanItem = Object.freeze({ ...without(target, "skipped"), ...(skipped ? { skipped: true } : {}) });
  return ok(items.map((i) => (i === target ? next : i)));
}

export function removeItem(items: readonly PlanItem[], id: string): Result<readonly PlanItem[], PlanError> {
  const target = items.find((i) => i.id === id);
  if (target === undefined) return err("unknown-item");
  if (target.locked === true) return err("locked");
  return ok(items.filter((i) => i !== target));
}

export function setRef(items: readonly PlanItem[], id: string, ref: PlanRef): Result<readonly PlanItem[], PlanError> {
  const target = items.find((i) => i.id === id);
  if (target === undefined) return err("unknown-item");
  // `createPlanRef` is not exported by the domain index: the item factory applies the same checks to the reference.
  const checked = createPlanItem({ id: target.id, day: target.day, slot: target.slot, ref });
  if (!checked.ok) return checked;
  return ok(items.map((i) => (i === target ? Object.freeze({ ...i, ref: checked.value.ref }) : i)));
}

function same(a: PlanItem, b: PlanItem): boolean {
  return a.day === b.day && a.slot === b.slot && a.locked === b.locked && a.skipped === b.skipped && JSON.stringify(a.ref) === JSON.stringify(b.ref);
}

export interface Changes {
  /** Items to write: new or changed. */
  readonly put: readonly PlanItem[];
  /** Ids to delete. */
  readonly remove: readonly string[];
}

/** What it takes to turn `from` into `to`: only the items that differ, so an undo never touches what it did not change. */
export function changesBetween(from: readonly PlanItem[], to: readonly PlanItem[]): Changes {
  const before = new Map(from.map((i) => [i.id, i]));
  const after = new Map(to.map((i) => [i.id, i]));
  const put = to.filter((i) => {
    const old = before.get(i.id);
    return old === undefined || !same(old, i);
  });
  const remove = from.filter((i) => !after.has(i.id)).map((i) => i.id);
  return { put, remove };
}

export function isEmpty(changes: Changes): boolean {
  return changes.put.length === 0 && changes.remove.length === 0;
}

/**
 * A first quantity for a food, so adding it takes one tap («aprirla meno»): what the person planned or ate of it last (a meal
 * logged off the plan counts, and on the same day it wins: it is what really went down), otherwise 100 of its own basis (g or ml).
 * Only a suggestion: the field is editable.
 */
export function suggestedQuantity(food: Food, plan: readonly PlanItem[], log: readonly MealLogEntry[] = []): Quantity {
  let last: { readonly day: string; readonly quantity: Quantity } | null = null;
  for (const item of plan) {
    if (item.ref.kind === "food" && item.ref.foodId === food.id && (last === null || item.day >= last.day)) last = { day: item.day, quantity: item.ref.quantity };
  }
  for (const entry of log) {
    if (entry.ref?.kind === "food" && entry.ref.foodId === food.id && (last === null || entry.day >= last.day)) last = { day: entry.day, quantity: entry.ref.quantity };
  }
  if (last !== null) return last.quantity;
  const made = createQuantity(100, food.basis);
  if (!made.ok) throw new Error("100 g and 100 ml are valid quantities");
  return made.value;
}

/** How often each food was planned or eaten: the search puts the usual ones first among equal matches. */
export function habitsOf(plan: readonly PlanItem[], log: readonly MealLogEntry[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const entry of [...plan, ...log]) {
    const ids = entry.ref?.kind === "food" ? [entry.ref.foodId] : [];
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

/** One thing the person usually eats off the plan, or a favourite food: what a single tap logs. */
export interface Usual {
  readonly meal: OtherMeal;
  /** The name to show: the food or recipe, or the label of free energy. */
  readonly label: string;
  /** How many times it was logged off the plan in that meal (0 for a favourite never logged there). */
  readonly count: number;
  readonly favourite: boolean;
}

/**
 * «The usual» of a meal for the off-plan sheet (SNW-640): what was logged off the plan in that meal, grouped by food, recipe or
 * label of free energy, the most frequent first (the one eaten last wins a tie), each in the amount eaten last; then the favourite
 * foods that are not there yet, in the amount suggested for them. A food or recipe that no longer exists is left out. At most `limit`.
 */
export function usualOffPlan(log: readonly MealLogEntry[], slot: string, data: Data, limit = 5): readonly Usual[] {
  const groups = new Map<string, { meal: OtherMeal; label: string; count: number; last: string }>();
  for (const entry of log) {
    if (entry.slot !== slot || entry.plannedItemId !== undefined) continue;
    let key: string;
    let label: string;
    let meal: OtherMeal;
    if (entry.ref === undefined) {
      key = `free:${entry.free.label ?? ""}:${String(entry.free.kcal)}`;
      label = entry.free.label ?? "";
      meal = { kind: "free", free: entry.free };
    } else if (entry.ref.kind === "food") {
      const food = data.foods.get(entry.ref.foodId);
      if (food === undefined) continue;
      key = `food:${food.id}`;
      label = food.name;
      meal = { kind: "ref", ref: entry.ref };
    } else if (entry.ref.kind === "recipe") {
      const recipe = data.recipes.get(entry.ref.recipeId);
      if (recipe === undefined) continue;
      key = `recipe:${recipe.id}`;
      label = recipe.name;
      meal = { kind: "ref", ref: entry.ref };
    } else continue;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { meal, label, count: 1, last: entry.day });
    else {
      group.count += 1;
      if (entry.day >= group.last) {
        group.last = entry.day;
        group.meal = meal;
      }
    }
  }
  const usual: Usual[] = [...groups.values()]
    .sort((a, b) => b.count - a.count || (a.last < b.last ? 1 : a.last > b.last ? -1 : 0))
    .map((g) => ({ meal: g.meal, label: g.label, count: g.count, favourite: false }));
  const shown = new Set(usual.flatMap((u) => (u.meal.kind === "ref" && u.meal.ref.kind === "food" ? [u.meal.ref.foodId] : [])));
  for (const id of data.marks?.favouriteFoods ?? []) {
    const food = data.foods.get(id);
    if (food === undefined || shown.has(id)) continue;
    usual.push({ meal: { kind: "ref", ref: { kind: "food", foodId: id, quantity: suggestedQuantity(food, data.plan, log) } }, label: food.name, count: 0, favourite: true });
  }
  return usual.slice(0, limit);
}

/** Days of log that tell what the person usually eats at an hour, and the times it must have been logged for it to be a habit. */
export const USUAL_DAYS = 60;
export const USUAL_MIN = 3;

/** The food or recipe the person usually eats around this hour, ready to be logged with one tap in the amount they usually eat. */
export interface UsualNow {
  readonly meal: Extract<OtherMeal, { kind: "ref" }>;
  readonly name: string;
  /** How many times it was logged in those meals in the last `USUAL_DAYS` days. */
  readonly count: number;
}

/**
 * «What I usually eat around now» (D3): the food or recipe logged most often in the meals that `minutes` since midnight touch
 * (±90 min), over the last 60 days up to `today`, in the amount usually eaten. `null` below 3 times, or when the food or recipe is gone.
 * Pure: it reads the log and writes nothing; the log keeps the meal, not the minute, so the hour is read as meals (`slotsNear`).
 */
export function usualNow(log: readonly MealLogEntry[], data: Pick<Data, "foods" | "recipes">, today: IsoDate, minutes: number): UsualNow | null {
  const window = lastDays(today, USUAL_DAYS);
  if (!window.ok) return null;
  const found = usualAt(log, slotsNear(minutes), window.value, USUAL_MIN);
  if (!found.ok || found.value === null) return null;
  const ref = found.value.ref;
  const name = ref.kind === "food" ? data.foods.get(ref.foodId)?.name : data.recipes.get(ref.recipeId)?.name;
  return name === undefined ? null : { meal: { kind: "ref", ref }, name, count: found.value.entries };
}

/** «As yesterday»: what was eaten in `slot` on the day before `day`, each in the amount eaten, to be logged again as it was. Foods and recipes that are gone are left out. */
export function sameMealYesterday(log: readonly MealLogEntry[], data: Pick<Data, "foods" | "recipes">, day: IsoDate, slot: string): readonly (OtherMeal & { readonly label: string })[] {
  const before = addDays(day, -1);
  const meals: (OtherMeal & { readonly label: string })[] = [];
  for (const entry of log) {
    if (entry.day !== before || entry.slot !== slot) continue;
    if (entry.ref === undefined) {
      meals.push({ kind: "free", free: entry.free, label: entry.free.label ?? "" });
      continue;
    }
    const ref = entry.ref;
    const label = ref.kind === "food" ? data.foods.get(ref.foodId)?.name : ref.kind === "recipe" ? data.recipes.get(ref.recipeId)?.name : undefined;
    if (label !== undefined) meals.push({ kind: "ref", ref, label });
  }
  return meals;
}
