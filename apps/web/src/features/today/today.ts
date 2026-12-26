import { daysBetween, parseScript, workoutDuration, type Activity, type DailySteps, type IsoDate, type PlannedWorkout, type WeighIn, type WeighInSource } from "@sinew/domain";
import type { GrandTotal, Kitchen, Problem } from "../pantry/kitchen";
import type { DayModel, Figure, Line } from "../mealplan/mealplan";
import { weightTrend } from "../progress/trend";
import { workoutsOn } from "../training/training";

/*
  What Today says, as PURE functions over values the other screens already compute. Nothing here reads the store, the clock or
  the network, and nothing is stored: every figure is derived again after each write. The numbers themselves come from the meal
  plan model, the kitchen and the weight trend; this file only picks what Today shows from them.
*/

// ------------------------------------------------------------------------------------------------------------- meals

export interface NextMeal {
  readonly slot: string;
  /** The items of that meal that are not yet marked, in plan order. */
  readonly lines: readonly Line[];
  /** Their energy; `null` when none of them has the datum, `partial` when only some do (a lower bound, never a zero). */
  readonly kcal: Figure | null;
}

/**
 * The meals of the day with something not yet eaten, in plan order, each with only the items still to eat. A line the model could
 * not calculate (a deleted recipe) cannot be marked, so it is never offered.
 */
function mealsLeft(day: DayModel): readonly NextMeal[] {
  const left: NextMeal[] = [];
  for (const slot of day.slots) {
    const lines = slot.lines.filter((line) => !line.eaten && line.problem === null);
    if (lines.length === 0) continue;
    const known = lines.flatMap((line) => (line.kcal === null ? [] : [line.kcal]));
    const kcal: Figure | null = known.length === 0 ? null : { amount: known.reduce((sum, value) => sum + value, 0), partial: known.length < lines.length };
    left.push({ slot: slot.slot, lines, kcal });
  }
  return left;
}

/** The first meal of the day with something not yet eaten. */
export const nextMeal = (day: DayModel): NextMeal | null => mealsLeft(day)[0] ?? null;

/** The meals still to come after the next one (SNW-7003): the day at a glance, never the next meal again. */
export const laterMeals = (day: DayModel): readonly NextMeal[] => mealsLeft(day).slice(1);

/** The meal-plan collections: a row of these that cannot be read is reported by the meals part, not again by the shopping part. */
const MEAL_COLLECTIONS: ReadonlySet<string> = new Set(["foods", "recipes", "plan_items", "meal_log"]);

/** The warnings of the shopping part: those the kitchen raised, minus the unreadable meal rows that the meals part already reports. */
export function shoppingProblems(problems: readonly Problem[]): readonly Problem[] {
  return problems.filter((problem) => !(problem.kind === "unreadable" && MEAL_COLLECTIONS.has(problem.row.collection)));
}

/** The meal a person is most likely logging at this hour of the day (a starting choice, changed with one tap in the sheet). */
export function slotAt(hour: number): string {
  return hour < 4 ? "snack" : hour < 11 ? "breakfast" : hour < 15 ? "lunch" : hour < 18 ? "snack" : "dinner";
}

// ----------------------------------------------------------------------------------------------------------- workouts

/** The workouts planned for `today`, timed ones first. */
export function workoutsToday(plan: readonly PlannedWorkout[], today: IsoDate): readonly PlannedWorkout[] {
  return workoutsOn(plan, today);
}

/** A workout without a script has nothing to run live. */
export const canStart = (workout: PlannedWorkout): boolean => workout.script.trim() !== "";

/**
 * How long the workout lasts: the length the plan declares, otherwise the one the script adds up to when every piece of it has a
 * known time. Unknown is `null` (shown as «?»), never 0: a set of reps without a time per rep has no honest duration.
 */
export function workoutSeconds(workout: PlannedWorkout): number | null {
  if (workout.durationSeconds !== undefined) return workout.durationSeconds;
  if (!canStart(workout)) return null;
  const parsed = parseScript(workout.script);
  if (!parsed.ok) return null;
  const duration = workoutDuration(parsed.value);
  return duration.exact && duration.seconds > 0 ? duration.seconds : null;
}

// -------------------------------------------------------------------------------------------------------------- weight

/** How far back the latest weigh-in is looked for. */
export const WEIGHT_LOOKBACK_DAYS = 90;

/** A mean of one weigh-in is that weigh-in again: the average is shown from two. */
export const MIN_AVERAGE_SAMPLES = 2;

/** The trend on the card is the last 30 days, and only when there are enough readings in them to be a shape. */
export const WEIGHT_CHART_DAYS = 30;
export const WEIGHT_CHART_MIN_READINGS = 3;

/** A latest weigh-in older than this many days is no longer «the weight»: the card says how old it is and asks for a new one. */
export const WEIGHT_STALE_DAYS = 3;

export interface WeightChartPoint {
  readonly day: IsoDate;
  /** The 7-day mean ending that day. */
  readonly average: number | null;
  /** The reading of that day, if there is one. */
  readonly raw: number | null;
}

export interface WeightSummary {
  /** The most recent day with a weight inside the look-back, as the domain's series resolves it. */
  readonly latest: { readonly day: IsoDate; readonly weightKg: number } | null;
  readonly recordedToday: boolean;
  /** Calendar days from the latest weigh-in to today (0 = today); `null` without one. */
  readonly daysAgo: number | null;
  /** Where the latest weight came from. */
  readonly source: WeighInSource | null;
  /** Mean of the last 7 days; `null` with fewer than `MIN_AVERAGE_SAMPLES` weigh-ins in them. */
  readonly average: number | null;
  readonly samples: number;
  /** This week's mean minus last week's; `null` when either week has too few weigh-ins. */
  readonly weeklyChangeKg: number | null;
  /** The last 30 days from the first reading in them, or `null` with fewer than `WEIGHT_CHART_MIN_READINGS` readings in them. */
  readonly chart: { readonly points: readonly WeightChartPoint[] } | null;
}

export function weightSummary(weighIns: readonly WeighIn[], today: IsoDate): WeightSummary {
  const trend = weightTrend(weighIns, today, WEIGHT_LOOKBACK_DAYS);
  if (!trend.ok) return { latest: null, recordedToday: false, daysAgo: null, source: null, average: null, samples: 0, weeklyChangeKg: null, chart: null };
  let latest: WeightSummary["latest"] = null;
  for (const point of trend.value.daily) if (point.weightKg !== null) latest = { day: point.day, weightKg: point.weightKg };
  const recent = trend.value.daily.slice(-WEIGHT_CHART_DAYS);
  const readings = recent.filter((p) => p.weightKg !== null).length;
  const means = trend.value.average.slice(-WEIGHT_CHART_DAYS);
  // The drawing starts at the first reading: the days before it have nothing to show and would only leave an empty stretch.
  const first = Math.max(0, recent.findIndex((p) => p.weightKg !== null));
  // The series keeps a reading typed or taken on the scale over one from intervals.icu on the same day: the source says the same.
  const ofLatest = latest === null ? [] : weighIns.filter((w) => w.day === latest?.day && w.outOfProtocol !== true);
  const source = ofLatest.find((w) => w.source !== "intervals")?.source ?? ofLatest[0]?.source ?? null;
  return {
    latest,
    recordedToday: latest?.day === today,
    daysAgo: latest === null ? null : daysBetween(latest.day, today),
    source,
    average: trend.value.currentSamples >= MIN_AVERAGE_SAMPLES ? trend.value.currentAverage : null,
    samples: trend.value.currentSamples,
    weeklyChangeKg: trend.value.weeklyChangeKg,
    chart:
      readings < WEIGHT_CHART_MIN_READINGS
        ? null
        : { points: recent.slice(first).map((p, i) => ({ day: p.day, average: means[first + i]?.average ?? null, raw: p.weightKg })) },
  };
}

// ------------------------------------------------------------------------------------------------------------ shopping

export interface ShoppingSummary {
  /** Foods to buy plus the extras written by hand: what the list shows. */
  readonly items: number;
  /** False when the plan and the extras give nothing to build a list from (so «0» would mean «no list», not «all covered»). */
  readonly hasList: boolean;
  readonly total: GrandTotal | null;
}

export function shoppingSummary(kitchen: Kitchen): ShoppingSummary {
  const foods = kitchen.list.rows.filter((row) => kitchen.foods.has(row.foodId)).length;
  return { items: foods + kitchen.extras.length, hasList: kitchen.plannedFoods > 0 || kitchen.extras.length > 0, total: kitchen.grandTotal };
}

// ----------------------------------------------------------------------------------------------------------- intervals

export interface IcuToday {
  /** The activity of today (the latest one), otherwise the latest ever read. */
  readonly activity: Activity | null;
  /** The step total of today, otherwise the latest day read. */
  readonly steps: DailySteps | null;
}

/** The newest item up to `today` (later days are ignored); on one day the one that starts last. */
function latestOf<T extends { readonly day: IsoDate }>(items: readonly T[], today: IsoDate, minute: (item: T) => number): T | null {
  let best: T | null = null;
  for (const item of items) {
    if (item.day > today) continue;
    if (best === null || item.day > best.day || (item.day === best.day && minute(item) > minute(best))) best = item;
  }
  return best;
}

/** Activity and steps to show, without adding them to anything: the day's steps include the steps of the activities, and the activity's energy is not read here. */
export function icuToday(activities: readonly Activity[], steps: readonly DailySteps[], today: IsoDate): IcuToday {
  return {
    activity: latestOf(activities, today, (activity) => activity.startMinute ?? 0),
    steps: latestOf(steps, today, () => 0),
  };
}
