import { addDays, daysBetween, isIsoDate, type IsoDate } from "./calendar";
import { nutrientsOf, type Food } from "./food";
import { consumptionMovement, type StockMovement } from "./ledger";
import { scaleMoney, sumCosts, type Cost, type Currency, type Price } from "./money";
import { createFreeIntake, freeNutrients, type FreeIntake, type FreeIntakeInput } from "./freeintake";
import type { NutrientKey, NutrientTotal } from "./nutrition";
import { activePlan, createPlanItem, dayTotals, toPlannedConsumption, type DayTotals, type FoodRef, type PlanError, type PlanItem, type PlanRef } from "./mealplan";
import type { Recipe } from "./recipe";
import { err, ok, type Result } from "./result";

/**
 * Check-in: weigh-ins, what was actually EATEN, how well it followed the plan, and goals.
 * Everything here is arithmetic over what the user recorded: no physiological formula, no body-composition estimate.
 * A day without data is "not recorded", never zero.
 */
export type CheckinError =
  | PlanError
  | "invalid-weight"
  | "invalid-body-fat"
  | "invalid-source"
  | "invalid-protocol"
  | "invalid-note"
  | "invalid-planned-item"
  | "invalid-free-intake"
  | "invalid-window"
  | "invalid-min-samples"
  | "invalid-range"
  | "range-too-long"
  | "invalid-coverage"
  | "invalid-kind"
  | "invalid-direction"
  | "invalid-target"
  | "invalid-unit"
  | "invalid-start"
  | "start-equals-target"
  | "wrong-direction"
  | "invalid-deadline"
  | "invalid-achieved-on"
  | "invalid-subject";

function blank(value: unknown): boolean {
  return typeof value !== "string" || value.trim() === "";
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Longest range any series function walks day by day (ten years): a hostile range cannot hang the app. */
const MAX_RANGE_DAYS = 3660;

export function daysOf(from: IsoDate, to: IsoDate): Result<readonly IsoDate[], CheckinError> {
  if (!isIsoDate(from) || !isIsoDate(to)) return err("invalid-day");
  const span = daysBetween(from, to);
  if (span < 0) return err("invalid-range");
  if (span + 1 > MAX_RANGE_DAYS) return err("range-too-long");
  const out: IsoDate[] = [];
  for (let i = 0; i <= span; i += 1) out.push(addDays(from, i));
  return ok(out);
}

// ---------------------------------------------------------------------------------------------
// Weigh-ins
// ---------------------------------------------------------------------------------------------

export const WEIGH_IN_SOURCES = ["manual", "scale", "intervals"] as const;
export type WeighInSource = (typeof WEIGH_IN_SOURCES)[number];

export type WeighIn = Readonly<{
  id: string;
  day: IsoDate;
  weightKg: number;
  bodyFatPercent?: number;
  /** Where the number comes from: always present, a reading is never anonymous. */
  source: WeighInSource;
  note?: string;
  /** Set only by the person, when the weigh-in was not taken under the protocol (morning, fasted: SCI-BC-02). Absent means «not said», which counts as in protocol. */
  outOfProtocol?: true;
}>;

export type WeighInInput = Readonly<{
  id: string;
  day: IsoDate;
  weightKg: number;
  bodyFatPercent?: number;
  source: WeighInSource;
  note?: string;
  outOfProtocol?: true;
}>;

export function createWeighIn(input: WeighInInput): Result<WeighIn, CheckinError> {
  if (blank(input.id)) return err("invalid-id");
  if (!isIsoDate(input.day)) return err("invalid-day");
  if (!finite(input.weightKg) || !(input.weightKg > 0)) return err("invalid-weight");
  if (input.bodyFatPercent !== undefined && (!finite(input.bodyFatPercent) || input.bodyFatPercent < 0 || input.bodyFatPercent > 100)) {
    return err("invalid-body-fat");
  }
  if (!(WEIGH_IN_SOURCES as readonly unknown[]).includes(input.source)) return err("invalid-source");
  if (input.note !== undefined && typeof input.note !== "string") return err("invalid-note");
  if (input.outOfProtocol !== undefined && input.outOfProtocol !== true) return err("invalid-protocol");
  return ok(Object.freeze({
    id: input.id,
    day: input.day,
    weightKg: input.weightKg,
    ...(input.bodyFatPercent === undefined ? {} : { bodyFatPercent: input.bodyFatPercent }),
    source: input.source,
    ...(input.note === undefined ? {} : { note: input.note }),
    ...(input.outOfProtocol === undefined ? {} : { outOfProtocol: true as const }),
  }));
}

/** One calendar day of the series: `weightKg` is `null` when nothing was recorded that day. */
export type WeightPoint = Readonly<{ day: IsoDate; weightKg: number | null }>;

/**
 * One point per day from `from` to `to`. With several weigh-ins on a day the LAST one in input order wins, except that
 * a weigh-in read from intervals.icu never takes the place of one typed or taken on the scale (the check-in wins),
 * so the number does not depend on the order the records happen to be listed in.
 */
export function weightSeries(weighIns: readonly WeighIn[], from: IsoDate, to: IsoDate): Result<readonly WeightPoint[], CheckinError> {
  const days = daysOf(from, to);
  if (!days.ok) return days;
  const byDay = new Map<IsoDate, WeighIn>();
  // SCI-BC-02: a weigh-in the person marked out of protocol stays a record, but it is not part of the series (trend, calibration).
  for (const w of weighIns) {
    if (w.outOfProtocol === true) continue;
    const kept = byDay.get(w.day);
    if (kept === undefined || w.source !== "intervals" || kept.source === "intervals") byDay.set(w.day, w);
  }
  return ok(days.value.map((day) => Object.freeze({ day, weightKg: byDay.get(day)?.weightKg ?? null })));
}

export type AveragePoint = Readonly<{
  day: IsoDate;
  /** Simple arithmetic mean of the days WITH data in the window; `null` when there are none. */
  average: number | null;
  samples: number;
  /** Days with data / days of the window (0..1). The window is the full length even at the start of the series. */
  coverage: number;
}>;

function windowOf(points: readonly WeightPoint[]): { mean: number | null; samples: number } {
  let sum = 0;
  let samples = 0;
  for (const p of points) {
    if (p.weightKg === null) continue;
    sum += p.weightKg;
    samples += 1;
  }
  return { mean: samples === 0 ? null : sum / samples, samples };
}

function validWindow(windowDays: number): boolean {
  return Number.isInteger(windowDays) && windowDays >= 1;
}

/** Trailing mean over `windowDays` days ending at each point (a contiguous daily series, as `weightSeries` gives). Gaps are not filled. */
export function movingAverage(series: readonly WeightPoint[], windowDays: number): Result<readonly AveragePoint[], CheckinError> {
  if (!validWindow(windowDays)) return err("invalid-window");
  return ok(series.map((point, i) => {
    const w = windowOf(series.slice(i + 1 - windowDays < 0 ? 0 : i + 1 - windowDays, i + 1));
    return Object.freeze({ day: point.day, average: w.mean, samples: w.samples, coverage: w.samples / windowDays });
  }));
}

export type WeeklyChangeOptions = Readonly<{
  /** Each of the two windows needs at least this many weigh-ins, or there is no verdict. */
  minSamples: number;
  /** Length of each window; 7 by default. */
  windowDays?: number;
}>;

/**
 * Mean of the last window minus mean of the window before it (kg). `null` unless both have at least `minSamples` weigh-ins.
 * Plain arithmetic on the recorded weights: it says nothing about energy balance.
 */
export function weeklyChange(series: readonly WeightPoint[], options: WeeklyChangeOptions): Result<number | null, CheckinError> {
  const windowDays = options.windowDays ?? 7;
  if (!validWindow(windowDays)) return err("invalid-window");
  if (!Number.isInteger(options.minSamples) || options.minSamples < 1) return err("invalid-min-samples");
  const n = series.length;
  const recent = windowOf(series.slice(n - windowDays < 0 ? 0 : n - windowDays, n));
  const previous = windowOf(series.slice(n - 2 * windowDays < 0 ? 0 : n - 2 * windowDays, n - windowDays < 0 ? 0 : n - windowDays));
  if (recent.mean === null || previous.mean === null) return ok(null);
  if (recent.samples < options.minSamples || previous.samples < options.minSamples) return ok(null);
  return ok(recent.mean - previous.mean);
}

// ---------------------------------------------------------------------------------------------
// What was actually eaten
// ---------------------------------------------------------------------------------------------

type EntryBase = Readonly<{ id: string; day: IsoDate; slot: string }>;

/** What was EATEN as a food or a recipe. Not the plan (intention) and not stock: a third thing, linked to the plan only by `plannedItemId`. */
export type FoodLogEntry = EntryBase & Readonly<{
  ref: FoodRef;
  /** The plan item this entry fulfils, if any. The quantity in `ref` is what was really eaten, which may differ from the plan. */
  plannedItemId?: string;
  free?: undefined;
}>;

/**
 * What was EATEN as free energy: it takes nothing out of the pantry. It fulfils a plan item only when that item is a planned
 * treat (`plannedItemId`); a treat eaten off the plan has none.
 */
export type FreeLogEntry = EntryBase & Readonly<{ free: FreeIntake; ref?: undefined; plannedItemId?: string }>;

export type MealLogEntry = FoodLogEntry | FreeLogEntry;

export type MealLogEntryInput = Readonly<{
  id: string;
  day: IsoDate;
  slot: string;
  /** Exactly one of `ref` and `free`. */
  ref?: PlanRef;
  free?: FreeIntakeInput;
  plannedItemId?: string;
}>;

export const isFoodEntry = (entry: MealLogEntry): entry is FoodLogEntry => entry.ref !== undefined;
export const isFreeEntry = (entry: MealLogEntry): entry is FreeLogEntry => entry.free !== undefined;

/** Checks a food or recipe entry like a plan item (same shape), or free energy; the optional link to the plan points at the item it fulfils (a food, a recipe or a planned treat). */
export function createMealLogEntry(input: MealLogEntryInput): Result<MealLogEntry, CheckinError> {
  if (input.plannedItemId !== undefined && blank(input.plannedItemId)) return err("invalid-planned-item");
  if ((input.ref === undefined) === (input.free === undefined)) return err("invalid-ref");
  if (input.free !== undefined) {
    const free = createFreeIntake(input.free);
    if (!free.ok) return free;
    if (blank(input.id)) return err("invalid-id");
    if (!isIsoDate(input.day)) return err("invalid-day");
    if (blank(input.slot)) return err("invalid-slot");
    return ok(Object.freeze({
      id: input.id,
      day: input.day,
      slot: input.slot.trim(),
      free: free.value,
      ...(input.plannedItemId === undefined ? {} : { plannedItemId: input.plannedItemId }),
    }));
  }
  if (input.ref === undefined) return err("invalid-ref");
  const item = createPlanItem({ id: input.id, day: input.day, slot: input.slot, ref: input.ref });
  if (!item.ok) return item;
  const ref = item.value.ref;
  // Free energy in the log is a `free` entry, never a `free` plan reference.
  if (ref.kind === "free") return err("invalid-ref");
  return ok(Object.freeze({
    id: item.value.id,
    day: item.value.day,
    slot: item.value.slot,
    ref,
    ...(input.plannedItemId === undefined ? {} : { plannedItemId: input.plannedItemId }),
  }));
}

/** Totals of what was eaten on one day: same rules as `dayTotals` (unknown is not zero, coverage, partial cost). Free energy counts; its unknown macros stay unknown and its cost is unknown. */
export function logDayTotals(
  entries: readonly MealLogEntry[],
  day: IsoDate,
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
  prices?: ReadonlyMap<string, Price>,
): Result<DayTotals, CheckinError> {
  const free = entries.flatMap((e) => (e.day === day && e.free !== undefined ? [freeNutrients(e.free)] : []));
  return dayTotals(entries.filter(isFoodEntry), day, foods, recipes, prices, free);
}

export type IntakeDay = Readonly<{
  day: IsoDate;
  /** False when nothing was logged that day: the day is "not recorded", NOT a zero-kcal day. */
  logged: boolean;
  /** `null` when the day is not logged, or when it is logged but unreadable (see `unreadable`). */
  totals: DayTotals | null;
  /** Set when a meal of the day points to a food or recipe that no longer exists: that day is declared unreadable, the others stay readable. */
  unreadable?: "unknown-food" | "unknown-recipe";
}>;

export type IntakeSeries = Readonly<{
  days: readonly IntakeDay[];
  /** Days with a readable log (an unreadable day is not counted here). */
  loggedDays: number;
  /** Days whose log points to a missing food or recipe. */
  unreadableDays: number;
}>;

/** Items by day, each list in input order: one pass, so a range of days never filters the whole list once per day. */
function groupByDay<T extends Readonly<{ day: IsoDate }>>(items: readonly T[]): ReadonlyMap<IsoDate, readonly T[]> {
  const groups = new Map<IsoDate, T[]>();
  for (const item of items) {
    const list = groups.get(item.day);
    if (list === undefined) groups.set(item.day, [item]);
    else list.push(item);
  }
  return groups;
}

function intakeFromGroups(
  logByDay: ReadonlyMap<IsoDate, readonly MealLogEntry[]>,
  from: IsoDate,
  to: IsoDate,
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
  prices?: ReadonlyMap<string, Price>,
): Result<IntakeSeries, CheckinError> {
  const range = daysOf(from, to);
  if (!range.ok) return range;
  const days: IntakeDay[] = [];
  let loggedDays = 0;
  let unreadableDays = 0;
  for (const day of range.value) {
    const entries = logByDay.get(day);
    if (entries === undefined) {
      days.push(Object.freeze({ day, logged: false, totals: null }));
      continue;
    }
    const totals = logDayTotals(entries, day, foods, recipes, prices);
    if (!totals.ok) {
      if (totals.error !== "unknown-food" && totals.error !== "unknown-recipe") return totals;
      days.push(Object.freeze({ day, logged: true, totals: null, unreadable: totals.error }));
      unreadableDays += 1;
      continue;
    }
    days.push(Object.freeze({ day, logged: true, totals: totals.value }));
    loggedDays += 1;
  }
  return ok(Object.freeze({ days, loggedDays, unreadableDays }));
}

export function intakeSeries(
  entries: readonly MealLogEntry[],
  from: IsoDate,
  to: IsoDate,
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
  prices?: ReadonlyMap<string, Price>,
): Result<IntakeSeries, CheckinError> {
  return intakeFromGroups(groupByDay(entries), from, to, foods, recipes, prices);
}

// ---------------------------------------------------------------------------------------------
// Plan vs eaten
// ---------------------------------------------------------------------------------------------

export type Adherence = Readonly<{
  day: IsoDate;
  /** Energy of the plan; `null` when the plan has no item that day. */
  plannedKcal: NutrientTotal | null;
  /** Energy eaten; `null` when nothing was logged that day. */
  eatenKcal: NutrientTotal | null;
  /** Eaten minus planned; `null` unless both exist. Lower bounds when a coverage is below 1. */
  differenceKcal: number | null;
  plannedItems: number;
  /** Plan items of the day that some log entry points to through `plannedItemId`. */
  eatenPlannedItems: number;
  /** `eatenPlannedItems / plannedItems`; `null` when the plan is empty (never a division by zero). */
  itemsShare: number | null;
}>;

export function adherence(
  planItems: readonly PlanItem[],
  logEntries: readonly MealLogEntry[],
  day: IsoDate,
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
): Result<Adherence, CheckinError> {
  if (!isIsoDate(day)) return err("invalid-day");
  return adherenceOf(day, planItems.filter((i) => i.day === day), logEntries.filter((e) => e.day === day), linkedPlanItems(logEntries), foods, recipes);
}

/** Ids of the plan items some log entry points to, over the whole log (an entry may be logged on another day). */
function linkedPlanItems(logEntries: readonly MealLogEntry[]): ReadonlySet<string> {
  const linked = new Set<string>();
  for (const e of logEntries) if (e.plannedItemId !== undefined) linked.add(e.plannedItemId);
  return linked;
}

/** `adherence` for one day from what is already known of it: that day's plan items and log entries, and the linked ids. */
function adherenceOf(
  day: IsoDate,
  allPlan: readonly PlanItem[],
  dayLog: readonly MealLogEntry[],
  linked: ReadonlySet<string>,
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
): Result<Adherence, CheckinError> {
  // A skipped meal is not planned any more as far as the comparison goes: neither a deficit nor a miss.
  const dayPlan = activePlan(allPlan);
  const planned = dayTotals(dayPlan, day, foods, recipes);
  if (!planned.ok) return planned;
  const eaten = dayLog.length > 0 ? logDayTotals(dayLog, day, foods, recipes) : null;
  if (eaten !== null && !eaten.ok) return eaten;
  const plannedKcal = planned.value.items === 0 ? null : planned.value.nutrients.kcal;
  const eatenKcal = eaten === null || !eaten.ok ? null : eaten.value.nutrients.kcal;
  const eatenPlannedItems = dayPlan.filter((i) => linked.has(i.id)).length;
  return ok(Object.freeze({
    day,
    plannedKcal,
    eatenKcal,
    differenceKcal: plannedKcal === null || eatenKcal === null ? null : eatenKcal.total - plannedKcal.total,
    plannedItems: dayPlan.length,
    eatenPlannedItems,
    itemsShare: dayPlan.length === 0 ? null : eatenPlannedItems / dayPlan.length,
  }));
}

// ---------------------------------------------------------------------------------------------
// Diet report
// ---------------------------------------------------------------------------------------------

export type DietReportOptions = Readonly<{
  /** Below this coverage an average is shown as unreliable. */
  minimumCoverage: number;
}>;

export type NutrientAverage = Readonly<{
  /** Mean of the daily totals over the logged days; a lower bound where coverage is below 1. `null` with no logged day. */
  perDay: number | null;
  /** Mean of the daily coverages. */
  coverage: number;
  reliable: boolean;
}>;

export type FoodShare = Readonly<{
  foodId: string;
  /** Energy eaten from this food in the range (kcal, known part only). */
  kcal: number;
  /** Share of all the known energy eaten; `null` if that is zero. */
  energyShare: number | null;
  /** Logged days on which the food appears. */
  days: number;
}>;

export type DietReport = Readonly<{
  from: IsoDate;
  to: IsoDate;
  loggedDays: number;
  /** Days left out because a meal points to a missing food or recipe. */
  unreadableDays: number;
  averages: Readonly<Record<"kcal" | "protein" | "carbs" | "fat", NutrientAverage>>;
  /** Mean cost per logged day; `null` without prices or with no priced food. */
  averageCost: Cost | null;
  /** True when some eaten food has no price: the cost is a lower bound. */
  partialCost: boolean;
  topByEnergy: readonly FoodShare[];
  topByFrequency: readonly FoodShare[];
  /** Mean over the days with a plan of the share of plan items eaten; `null` if no such day. */
  meanItemsShare: number | null;
  /** Mean of eaten minus planned kcal over the days where both exist; `null` if no such day. */
  meanDifferenceKcal: number | null;
  days: readonly IntakeDay[];
}>;

const REPORT_MACROS = ["kcal", "protein", "carbs", "fat"] as const satisfies readonly NutrientKey[];
const TOP = 5;

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function byIdThen(a: FoodShare, b: FoodShare, primary: number): number {
  if (primary !== 0) return primary;
  return a.foodId < b.foodId ? -1 : a.foodId > b.foodId ? 1 : 0;
}

export function dietReport(
  planItems: readonly PlanItem[],
  logEntries: readonly MealLogEntry[],
  from: IsoDate,
  to: IsoDate,
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
  prices: ReadonlyMap<string, Price> | undefined,
  options: DietReportOptions,
): Result<DietReport, CheckinError> {
  if (!finite(options.minimumCoverage) || options.minimumCoverage < 0 || options.minimumCoverage > 1) return err("invalid-coverage");
  const logByDay = groupByDay(logEntries);
  const series = intakeFromGroups(logByDay, from, to, foods, recipes, prices);
  if (!series.ok) return series;
  const logged = series.value.days.filter((d): d is IntakeDay & { totals: DayTotals } => d.totals !== null);

  const averages = Object.fromEntries(REPORT_MACROS.map((key) => {
    const perDay = mean(logged.map((d) => d.totals.nutrients[key].total));
    const coverage = mean(logged.map((d) => d.totals.nutrients[key].coverage)) ?? 0;
    return [key, Object.freeze({ perDay, coverage, reliable: perDay !== null && coverage >= options.minimumCoverage })];
  })) as Record<(typeof REPORT_MACROS)[number], NutrientAverage>;

  // Cost: sum of the daily costs divided by the logged days.
  let averageCost: Cost | null = null;
  let partialCost = false;
  let currency: Currency | null = null;
  const costs: Cost[] = [];
  for (const d of logged) {
    if (d.totals.partialCost) partialCost = true;
    if (d.totals.cost === null) continue;
    currency ??= d.totals.cost.money.currency;
    if (d.totals.cost.money.currency !== currency) return err("currency-mismatch");
    costs.push(d.totals.cost);
  }
  if (currency !== null && logged.length > 0) {
    const sum = sumCosts(costs, currency);
    if (!sum.ok) return err(sum.error === "currency-mismatch" ? "currency-mismatch" : "out-of-range");
    const each = scaleMoney(sum.value.money, 1, logged.length);
    if (!each.ok) return err("out-of-range");
    averageCost = { money: each.value, estimated: sum.value.estimated };
  }

  // Habits: per food, energy eaten (recipes are split into their ingredients) and number of days it appears.
  const energy = new Map<string, number>();
  const appearsOn = new Map<string, Set<IsoDate>>();
  for (const d of logged) {
    const parts = toPlannedConsumption((logByDay.get(d.day) ?? []).filter(isFoodEntry), recipes, new Map());
    if (!parts.ok) return parts;
    for (const part of parts.value) {
      const food = foods.get(part.foodId);
      if (food === undefined) return err("unknown-food");
      const amounts = nutrientsOf(food, part.quantity);
      if (!amounts.ok) return err(amounts.error === "conversion-required" ? "conversion-required" : "out-of-range");
      const set = appearsOn.get(part.foodId) ?? new Set<IsoDate>();
      set.add(d.day);
      appearsOn.set(part.foodId, set);
      const kcal = amounts.value.kcal;
      if (kcal !== null) energy.set(part.foodId, (energy.get(part.foodId) ?? 0) + kcal);
    }
  }
  let knownEnergy = 0;
  for (const kcal of energy.values()) knownEnergy += kcal;
  const share = (foodId: string): FoodShare => {
    const kcal = energy.get(foodId) ?? 0;
    return Object.freeze({ foodId, kcal, energyShare: knownEnergy > 0 ? kcal / knownEnergy : null, days: appearsOn.get(foodId)?.size ?? 0 });
  };
  const topByEnergy = [...energy.keys()].map(share).sort((a, b) => byIdThen(a, b, b.kcal - a.kcal)).slice(0, TOP);
  const topByFrequency = [...appearsOn.keys()].map(share).sort((a, b) => byIdThen(a, b, b.days - a.days)).slice(0, TOP);

  // Adherence over the logged days that have a plan.
  const shares: number[] = [];
  const differences: number[] = [];
  const planByDay = groupByDay(planItems);
  const linked = linkedPlanItems(logEntries);
  for (const d of logged) {
    const a = adherenceOf(d.day, planByDay.get(d.day) ?? [], logByDay.get(d.day) ?? [], linked, foods, recipes);
    if (!a.ok) return a;
    if (a.value.itemsShare !== null) shares.push(a.value.itemsShare);
    if (a.value.differenceKcal !== null) differences.push(a.value.differenceKcal);
  }

  return ok(Object.freeze({
    from,
    to,
    loggedDays: series.value.loggedDays,
    unreadableDays: series.value.unreadableDays,
    averages: Object.freeze(averages),
    averageCost,
    partialCost,
    topByEnergy,
    topByFrequency,
    meanItemsShare: mean(shares),
    meanDifferenceKcal: mean(differences),
    days: series.value.days,
  }));
}

// ---------------------------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------------------------

export const GOAL_KINDS = ["weight", "body-fat", "distance", "time", "load", "reps", "custom"] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];
export type GoalDirection = "decrease" | "increase";

export type Goal = Readonly<{
  id: string;
  kind: GoalKind;
  direction: GoalDirection;
  target: number;
  unit: string;
  /**
   * What the goal is about: the exercise or the distance it refers to (the subject of a personal record, e.g. «Pull-up», «5 km»).
   * Without it a training goal cannot be compared with any result, so its progress is not computable. Absent on weight and body fat.
   */
  subject?: string;
  deadline?: IsoDate;
  startValue: number;
  startDay: IsoDate;
  /** The day it was said to be reached (an imported goal, or one with nothing measured). Measurements, where there are any, decide instead of it. */
  achievedOn?: IsoDate;
}>;

export type GoalInput = Goal;

export function createGoal(input: GoalInput): Result<Goal, CheckinError> {
  if (blank(input.id)) return err("invalid-id");
  if (!(GOAL_KINDS as readonly unknown[]).includes(input.kind)) return err("invalid-kind");
  if (input.direction !== "decrease" && input.direction !== "increase") return err("invalid-direction");
  if (!finite(input.target)) return err("invalid-target");
  if (blank(input.unit)) return err("invalid-unit");
  if (!finite(input.startValue)) return err("invalid-start");
  if (!isIsoDate(input.startDay)) return err("invalid-day");
  if (input.subject !== undefined && blank(input.subject)) return err("invalid-subject");
  if (input.startValue === input.target) return err("start-equals-target");
  if (input.direction === "decrease" ? input.startValue < input.target : input.startValue > input.target) return err("wrong-direction");
  if (input.deadline !== undefined && (!isIsoDate(input.deadline) || input.deadline < input.startDay)) return err("invalid-deadline");
  if (input.achievedOn !== undefined && (!isIsoDate(input.achievedOn) || input.achievedOn < input.startDay)) return err("invalid-achieved-on");
  return ok(Object.freeze({
    id: input.id,
    kind: input.kind,
    direction: input.direction,
    target: input.target,
    unit: input.unit.trim(),
    ...(input.subject === undefined ? {} : { subject: input.subject.trim() }),
    ...(input.deadline === undefined ? {} : { deadline: input.deadline }),
    startValue: input.startValue,
    startDay: input.startDay,
    ...(input.achievedOn === undefined ? {} : { achievedOn: input.achievedOn }),
  }));
}

export type GoalProgress = Readonly<{
  /** Latest recorded value from the start day to today; `null` if there is none. */
  current: number | null;
  /** 0..1 on the latest value; 1 exactly while the target is met. */
  fraction: number;
  /** How far the latest value is from the target, in the unit of the goal: 0 when met, `null` without a value. */
  remaining: number | null;
  /** True while the latest value meets the target: one low reading weeks ago does not make a goal reached today. */
  achieved: boolean;
  /** First measurement that met the target (the stored date when nothing is measured); `null` while not achieved. */
  achievedOn: IsoDate | null;
  /** First measurement that met the target, whether it is still met or not; `null` when none did. */
  touchedOn: IsoDate | null;
  /** Days to the deadline, 0 on that day and after it (`expired` tells the two apart); `null` without a deadline. */
  daysLeft: number | null;
  /** The deadline is before today. */
  expired: boolean;
}>;

export function goalProgress(goal: Goal, valuesByDay: ReadonlyMap<IsoDate, number>, today: IsoDate): GoalProgress {
  const meets = (v: number): boolean => (goal.direction === "decrease" ? v <= goal.target : v >= goal.target);
  const days = [...valuesByDay.keys()].filter((d) => d >= goal.startDay && d <= today && finite(valuesByDay.get(d))).sort();
  let current: number | null = null;
  let touchedOn: IsoDate | null = null;
  for (const d of days) {
    current = valuesByDay.get(d) as number;
    if (touchedOn === null && meets(current)) touchedOn = d;
  }
  // The latest value decides. A stored date is believed only while there is no measurement to check it against.
  const stored = goal.achievedOn !== undefined && goal.achievedOn <= today ? goal.achievedOn : null;
  const achievedOn = current === null ? stored : meets(current) ? touchedOn : null;
  const achieved = achievedOn !== null;
  let fraction = achieved ? 1 : 0;
  if (!achieved && current !== null) {
    const raw = (current - goal.startValue) / (goal.target - goal.startValue);
    fraction = raw > 0 ? raw : 0;
  }
  const remaining = current === null ? null : achieved ? 0 : goal.direction === "decrease" ? current - goal.target : goal.target - current;
  const left = goal.deadline === undefined ? null : daysBetween(today, goal.deadline);
  return Object.freeze({ current, fraction, remaining, achieved, achievedOn, touchedOn, daysLeft: left !== null && left < 0 ? 0 : left, expired: left !== null && left < 0 });
}

/** Plan items that have a log entry pointing at them are fulfilled: the plan stops reserving stock for them. Maps plan item id → log entry id. */
export function fulfilledByLog(log: readonly MealLogEntry[]): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const entry of log) if (entry.plannedItemId !== undefined) map.set(entry.plannedItemId, entry.id);
  return map;
}

/**
 * Eating something for real, as stock: one consumption movement per ingredient (one for a plain food). The id comes from
 * `idFor(foodId)`, which the caller derives from the log entry, so recording the same meal twice writes the same movements.
 */
export function consumptionFromLog(
  entry: MealLogEntry,
  recipes: ReadonlyMap<string, Recipe>,
  idFor: (foodId: string) => string,
): Result<readonly StockMovement[], PlanError> {
  // Free energy is not in the pantry: it takes nothing out of it.
  if (entry.ref === undefined) return ok([]);
  const asPlanItem = createPlanItem({ id: entry.id, day: entry.day, slot: entry.slot, ref: entry.ref });
  if (!asPlanItem.ok) return asPlanItem;
  const planned = toPlannedConsumption([asPlanItem.value], recipes, new Map());
  if (!planned.ok) return planned;
  return ok(planned.value.map((p) => consumptionMovement(idFor(p.foodId), p.foodId, p.day, p.quantity)));
}
