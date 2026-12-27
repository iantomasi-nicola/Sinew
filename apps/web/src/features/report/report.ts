import type { ExtraPurchase, NutritionLimits } from "@sinew/data";
import {
  addDays,
  addExtraSpend,
  daysBetween,
  dietReport,
  dismissedKeys,
  pairWorkouts,
  suggestRecords,
  sortHealth,
  spendBy,
  targetDeltas,
  workoutRecapModel,
  type Activity,
  type Aisle,
  type DailyWellness,
  type Food,
  type HrvMethod,
  type GlucoseMeasure,
  type HealthMeasure,
  type IsoDate,
  type MealLogEntry,
  type Money,
  type NutrientAverage,
  type NutrientTarget,
  type PressureMeasure,
  type PersonalRecord,
  type PlannedWorkout,
  type Recipe,
  type RecordDismissal,
  type StockMovement,
  type WeighIn,
  type WellnessReading,
  type WorkoutSession,
} from "@sinew/domain";
import { mondayOf, TARGET_OPTIONS } from "../mealplan/mealplan";
import { todayOf } from "../pantry/kitchen";
import { buildLog, doneOf, type Entry } from "../training/log";
import { meanRmssd } from "@sinew/science";
import { WELLNESS_SWITCHES } from "../insights/model";
import { weightTrend } from "../progress/trend";

/*
  The report of one week (Monday to Sunday), read from the local records. PURE: nothing is written and no new formula is
  introduced: every figure is a count, a sum or a mean of what was recorded, through the domain functions that already
  exist (diet report, weight trend, spending, workout recap). The rule everywhere: unknown is not zero. A day nobody
  recorded is «not recorded», a missing price is counted as missing, a missing measurement stays missing.
*/

/** Below this share of known energy an average is shown as incomplete (the same choice as the Progress screen). */
export const MIN_COVERAGE = 0.8;

/** A comparison between two periods needs at least this share of the days of each one logged; below it the comparison is not shown (SNW-881). */
export const MIN_COMPARE_DAYS = 0.5;

export interface ReportInput {
  /** Any day of the wanted week; the report is for the Monday-to-Sunday week that contains it. */
  readonly week: IsoDate;
  readonly today: IsoDate;
  readonly meals: readonly MealLogEntry[];
  readonly foods: ReadonlyMap<string, Food>;
  readonly recipes: ReadonlyMap<string, Recipe>;
  /** Days declared «I record nothing». */
  readonly skippedDays: ReadonlySet<IsoDate>;
  readonly limits: NutritionLimits | null;
  readonly weighIns: readonly WeighIn[];
  readonly wellness: readonly DailyWellness[];
  readonly sessions: readonly WorkoutSession[];
  readonly activities: readonly Activity[];
  readonly planned: readonly PlannedWorkout[];
  readonly records: readonly PersonalRecord[];
  readonly dismissed: readonly RecordDismissal[];
  readonly movements: readonly StockMovement[];
  readonly extraPurchases: readonly ExtraPurchase[];
  readonly health: readonly HealthMeasure[];
  /** Day of each progress photo (the photos themselves stay on the Photos screen). */
  readonly photoDays: readonly IsoDate[];
}

export type MacroKey = "kcal" | "protein" | "carbs" | "fat";
export const MACROS: readonly MacroKey[] = ["kcal", "protein", "carbs", "fat"];

/** One day of the week for the chart: `kcal` is `null` when the day was not logged (a day not recorded is not a day of zero). */
export interface IntakeDayFigure {
  readonly day: IsoDate;
  readonly future: boolean;
  readonly logged: boolean;
  readonly kcal: number | null;
  /** The day against the energy limit by the domain's verdict; `null` without a limit, an unlogged day or too little data. */
  readonly inLimit: boolean | null;
}

/** The mean of the week before, for the comparison; `null` when it had no logged day. */
export interface PreviousWeek {
  readonly kcal: number | null;
  readonly protein: number | null;
  readonly loggedDays: number;
}

export interface MacroRow extends NutrientAverage {
  readonly key: MacroKey;
  readonly limit: NutrientTarget | null;
}

export type Nutrition =
  | { readonly status: "future" }
  | { readonly status: "error" }
  | {
      readonly status: "ready";
      /** Days of the week that have already started (today included). */
      readonly elapsedDays: number;
      readonly loggedDays: number;
      /** Days declared «I record nothing» with nothing logged. */
      readonly skippedDays: number;
      /** Days that have passed with nothing logged and no declaration. */
      readonly missedDays: number;
      readonly rows: readonly MacroRow[];
      /** The seven days of the week, Monday first. */
      readonly days: readonly IntakeDayFigure[];
      /** Logged days whose energy is inside the limit, over the logged days that can be judged; `null` without an energy limit. */
      readonly daysInLimit: { readonly count: number; readonly of: number } | null;
      readonly previous: PreviousWeek;
      /** This week's mean minus the week before's, in kcal per logged day; `null` unless both periods have at least half of their days logged (SNW-881). */
      readonly kcalChange: number | null;
      /** Entries logged, and the ones that do not come from the plan (they are counted in the figures). */
      readonly entries: number;
      readonly offPlanEntries: number;
      /** Foods eaten on most days, most frequent first. */
      readonly topFoods: readonly { readonly foodId: string; readonly days: number }[];
    };

/** A planned workout of a day already over that nothing done covers (by `pairWorkouts`, one by one). */
export interface MissedWorkout {
  readonly id: string;
  readonly day: IsoDate;
  readonly title: string;
  readonly sport: string;
}

/** What was done in the same days of the week before; the comparison exists only when that week has something recorded. */
export interface PreviousTraining {
  readonly sessions: number;
  readonly seconds: number;
}

export interface Training {
  /** Sessions and activities of the week, one source per real session. */
  readonly done: number;
  readonly planned: number;
  /** Planned workouts of days already over that nothing done covers, in day order (today and the future are not missed). */
  readonly missed: readonly MissedWorkout[];
  /** The same days of the week before; `null` when it had nothing recorded. */
  readonly previous: PreviousTraining | null;
  /** Total time of what was done; `null` when nothing was done. */
  readonly seconds: number | null;
  /** Metres of the activities that have a distance; `null` when none has one. */
  readonly meters: number | null;
  /** Sum of kg x reps of the sets that have both; `null` when no session has any. */
  readonly volumeKg: number | null;
  /** Strength sets with no recorded load: not in the volume, not zero. */
  readonly uncountedSets: number;
  readonly recordsBeaten: number;
}

export interface WellnessMean {
  readonly mean: number;
  /** Days of the week the mean rests on. */
  readonly days: number;
  /** `measured` only when every reading came from a device or intervals.icu; typed values make it `user`. */
  readonly provenance: "measured" | "user";
}

/** One HRV row: each declared measure stays on its own row, never converted or mixed (SCI-WE-02). */
export interface HrvRow extends WellnessMean {
  readonly method: HrvMethod;
  /** True for the rMSSD geometric mean (a derived figure); the other measures are plain means of the mornings recorded. */
  readonly derived: boolean;
}

export interface Body {
  /** Mean of the weigh-ins of the 7 days ending on the last day that has started; `null` without any. */
  readonly weightMean: number | null;
  readonly weightSamples: number;
  /** This week's mean minus last week's; `null` unless both weeks have enough weigh-ins. */
  readonly weightChange: number | null;
  readonly sleepMinutes: WellnessMean | null;
  readonly restingHeartRate: WellnessMean | null;
  /** Rows by declared measure, rMSSD first; empty when nothing qualifies (rMSSD needs three readings in the week). */
  readonly hrv: readonly HrvRow[];
  /** Mean of the soreness scale (0..10) over the days it was typed. */
  readonly doms: WellnessMean | null;
  /** Mean of the water typed, in ml per day recorded. */
  readonly waterMl: WellnessMean | null;
}

/** The health measures of the week: how many and the latest, as typed. Nothing is judged and no mean is taken. */
export interface Health {
  readonly pressure: { readonly count: number; readonly last: PressureMeasure } | null;
  readonly glucose: { readonly count: number; readonly last: GlucoseMeasure } | null;
  /** Laboratory reports of the week and the results they hold. */
  readonly labs: { readonly count: number; readonly results: number } | null;
}

/** What was paid for the foods of one aisle (`aisle` is `null` for a food with no aisle) or one food, from the purchases that carry a price. */
export interface SpendRow {
  readonly aisle: Aisle | null;
  readonly name: string;
  readonly spent: Money;
  readonly purchases: number;
}

export type Spending =
  | { readonly status: "error" }
  | {
      readonly status: "ready";
      /** Purchases of the week (priced or not). */
      readonly purchases: number;
      /** What was paid, from the purchases that carry a price; `null` when none does. */
      readonly total: Money | null;
      /** Purchases with no price: the total is a lower bound. */
      readonly unpriced: number;
      /** Foods only (extras are not in these two), biggest first; empty when no food purchase has a price. */
      readonly byAisle: readonly SpendRow[];
      readonly byFood: readonly SpendRow[];
    };

export interface HabitDay {
  readonly day: IsoDate;
  /** The day has not started yet. */
  readonly future: boolean;
  readonly skipped: boolean;
  readonly checkin: boolean;
  readonly meals: boolean;
  readonly workout: boolean;
}

/** Days with each habit in the last `weeks` weeks ending on the last day that has started: plain counts, no score and no verdict (SNW-886). */
export interface HabitWindow {
  readonly weeks: 4 | 12;
  readonly days: number;
  readonly checkinDays: number;
  readonly mealDays: number;
  readonly workoutDays: number;
}

export interface Habits {
  readonly series: readonly HabitWindow[];
  readonly days: readonly HabitDay[];
  readonly checkins: number;
  readonly mealDays: number;
  readonly workoutDays: number;
}

export interface WeekReport {
  readonly monday: IsoDate;
  readonly sunday: IsoDate;
  /** The week contains today. */
  readonly current: boolean;
  /** Days that have started. */
  readonly elapsed: number;
  readonly nutrition: Nutrition;
  readonly training: Training;
  readonly body: Body;
  /** `null` when nothing was measured: the card is left out and it is not a gap, most weeks have none. */
  readonly health: Health | null;
  readonly spending: Spending;
  readonly habits: Habits;
  /** Progress photos taken in the week (a count: 0 is a real zero, the photos are always local). */
  readonly photos: number;
}

const inRange = (day: IsoDate, from: IsoDate, to: IsoDate): boolean => day >= from && day <= to;

function nutritionOf(input: ReportInput, monday: IsoDate, last: IsoDate, elapsed: number): Nutrition {
  if (elapsed === 0) return { status: "future" };
  const report = dietReport([], input.meals, monday, last, input.foods, input.recipes, undefined, { minimumCoverage: MIN_COVERAGE });
  if (!report.ok) return { status: "error" };
  const week = report.value;
  const declared = week.days.filter((d) => !d.logged && input.skippedDays.has(d.day)).length;
  const inWeek = input.meals.filter((e) => inRange(e.day, monday, last));
  const kcalLimit = input.limits?.kcal;
  const byDay = new Map(week.days.map((d) => [d.day, d]));
  const days: IntakeDayFigure[] = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i);
    const found = byDay.get(day);
    const totals = found?.totals ?? null;
    let inLimit: boolean | null = null;
    if (totals !== null && kcalLimit !== undefined) {
      const status = targetDeltas(totals.nutrients, { kcal: kcalLimit }, TARGET_OPTIONS).kcal?.status;
      inLimit = status === undefined || status === "unknown" ? null : status === "ok";
    }
    return { day, future: day > input.today, logged: totals !== null, kcal: totals === null || totals.nutrients.kcal.coverage === 0 ? null : totals.nutrients.kcal.total, inLimit };
  });
  const judged = days.filter((d) => d.inLimit !== null);
  const before = dietReport([], input.meals, addDays(monday, -7), addDays(monday, -1), input.foods, input.recipes, undefined, { minimumCoverage: MIN_COVERAGE });
  const previous: PreviousWeek = before.ok
    ? { kcal: before.value.averages.kcal.perDay, protein: before.value.averages.protein.perDay, loggedDays: before.value.loggedDays }
    : { kcal: null, protein: null, loggedDays: 0 };
  const thisMean = week.averages.kcal.perDay;
  const prevMean = previous.kcal;
  const covered = week.loggedDays / elapsed >= MIN_COMPARE_DAYS && previous.loggedDays / 7 >= MIN_COMPARE_DAYS;
  return {
    status: "ready",
    elapsedDays: elapsed,
    loggedDays: week.loggedDays,
    skippedDays: declared,
    missedDays: elapsed - week.loggedDays - declared,
    rows: MACROS.map((key) => ({ key, ...week.averages[key], limit: input.limits?.[key] ?? null })),
    days,
    daysInLimit: kcalLimit === undefined ? null : { count: judged.filter((d) => d.inLimit === true).length, of: judged.length },
    previous,
    kcalChange: covered && thisMean !== null && prevMean !== null ? thisMean - prevMean : null,
    entries: inWeek.length,
    offPlanEntries: inWeek.filter((e) => e.plannedItemId === undefined).length,
    topFoods: week.topByFrequency.map((f) => ({ foodId: f.foodId, days: f.days })),
  };
}

/**
 * Records beaten by the activities of the week (SNW-880): the longest distance of each sport against the longest before the week
 * (earlier activities and stored records of that sport), through the domain's `suggestRecords`. A first result is not a record beaten.
 */
function activityRecordsBeaten(entries: readonly Entry[], monday: IsoDate, sunday: IsoDate, stored: readonly PersonalRecord[], dismissed: ReturnType<typeof dismissedKeys>): number {
  const longest = (list: readonly Entry[]): Map<string, Entry & { readonly kind: "activity" }> => {
    const best = new Map<string, Entry & { readonly kind: "activity" }>();
    for (const e of list) {
      if (e.kind !== "activity" || e.meters === undefined || e.meters <= 0) continue;
      const known = best.get(e.sport.trim().toLowerCase());
      if (known === undefined || (known.meters ?? 0) < e.meters) best.set(e.sport.trim().toLowerCase(), e);
    }
    return best;
  };
  const before = longest(entries.filter((e) => e.day < monday));
  const week = longest(entries.filter((e) => inRange(e.day, monday, sunday)));
  let count = 0;
  for (const [sport, entry] of week) {
    const meters = entry.meters ?? 0;
    const history: PersonalRecord[] = stored.filter((r) => r.kind === "max-distance" && r.unit === "m" && r.subject.trim().toLowerCase() === sport && r.day < monday);
    const earlier = before.get(sport);
    if (earlier?.meters !== undefined) history.push({ id: `activity:${earlier.id}`, kind: "max-distance", subject: sport, value: earlier.meters, unit: "m", day: earlier.day });
    if (history.length === 0) continue;
    const made = suggestRecords(history, [{ subject: sport, kind: "max-distance", value: meters, unit: "m", day: entry.day }], dismissed);
    if (made.ok) count += made.value.filter((s) => s.previousBest !== null).length;
  }
  return count;
}

function trainingOf(input: ReportInput, monday: IsoDate, sunday: IsoDate, elapsed: number): Training {
  const log = buildLog(input.sessions, input.activities);
  const entries = log.entries.filter((e) => inRange(e.day, monday, sunday));
  const done = entries.length;
  const weekPlan = input.planned.filter((p) => inRange(p.day, monday, sunday));
  const pairing = pairWorkouts(weekPlan, entries.map(doneOf));
  const missed = pairing.pairs.flatMap((pair) => (pair.done === null && pair.planned.day < input.today ? [{ id: pair.planned.id, day: pair.planned.day, title: pair.planned.title, sport: pair.planned.sport }] : []));
  const before = elapsed === 0 ? [] : log.entries.filter((e) => inRange(e.day, addDays(monday, -7), addDays(monday, elapsed - 8)));
  const meters = entries.flatMap((e) => (e.kind === "activity" && e.meters !== undefined && e.meters > 0 ? [e.meters] : []));
  const dismissed = dismissedKeys(input.dismissed);
  let volume = 0;
  let withVolume = 0;
  let uncounted = 0;
  let beaten = 0;
  for (const session of input.sessions) {
    const day = todayOf(session.startedAtMs);
    if (!inRange(day, monday, sunday)) continue;
    const recap = workoutRecapModel({ session }, { decimals: 1, decimalSeparator: ".", include: ["volume", "records"], day, records: input.records, dismissed });
    if (!recap.ok) continue;
    if (recap.value.volume !== undefined) {
      volume += recap.value.volume.kg;
      withVolume += 1;
      uncounted += recap.value.volume.uncountedSets;
    }
    beaten += recap.value.records?.length ?? 0;
  }
  beaten += activityRecordsBeaten(log.entries, monday, sunday, input.records, dismissed);
  return {
    done,
    planned: weekPlan.length,
    missed,
    previous: before.length === 0 ? null : { sessions: before.length, seconds: before.reduce((sum, e) => sum + e.seconds, 0) },
    seconds: done === 0 ? null : entries.reduce((sum, e) => sum + e.seconds, 0),
    meters: meters.length === 0 ? null : meters.reduce((sum, m) => sum + m, 0),
    volumeKg: withVolume === 0 ? null : volume,
    uncountedSets: uncounted,
    recordsBeaten: beaten,
  };
}

type MeanField = "sleepMinutes" | "restingHeartRate" | "doms" | "waterMl";

function wellnessMean(entries: readonly DailyWellness[], field: MeanField, monday: IsoDate, last: IsoDate): WellnessMean | null {
  const readings = entries.flatMap((e) => {
    const reading = e[field];
    return inRange(e.day, monday, last) && reading !== undefined ? [reading] : [];
  });
  return meanOf(readings);
}

function meanOf(readings: readonly WellnessReading[]): WellnessMean | null {
  if (readings.length === 0) return null;
  return {
    mean: readings.reduce((sum, r) => sum + r.value, 0) / readings.length,
    days: readings.length,
    provenance: readings.every((r) => r.provenance === "measured") ? "measured" : "user",
  };
}

const HRV_ORDER: readonly HrvMethod[] = ["rmssd", "sdnn", "unspecified"];

function hrvRows(entries: readonly DailyWellness[], monday: IsoDate, last: IsoDate): readonly HrvRow[] {
  const readings = entries.flatMap((e) => (inRange(e.day, monday, last) && e.hrv !== undefined ? [e.hrv] : []));
  const rows: HrvRow[] = [];
  for (const method of HRV_ORDER) {
    const own = readings.filter((r) => (r.method ?? "unspecified") === method);
    const plain = meanOf(own);
    if (plain === null) continue;
    if (method !== "rmssd") {
      rows.push({ ...plain, method, derived: false });
      continue;
    }
    const made = meanRmssd(own.map((r) => r.value), 7, { enabled: WELLNESS_SWITCHES["SCI-WE-02"] });
    if (made.status === "ok") rows.push({ ...plain, mean: made.value.value, method, derived: true });
  }
  return rows;
}

function bodyOf(input: ReportInput, monday: IsoDate, last: IsoDate, elapsed: number): Body {
  if (elapsed === 0) return { weightMean: null, weightSamples: 0, weightChange: null, sleepMinutes: null, restingHeartRate: null, hrv: [], doms: null, waterMl: null };
  const trend = weightTrend(input.weighIns, last, 7);
  return {
    weightMean: trend.ok ? trend.value.currentAverage : null,
    weightSamples: trend.ok ? trend.value.currentSamples : 0,
    weightChange: trend.ok ? trend.value.weeklyChangeKg : null,
    sleepMinutes: wellnessMean(input.wellness, "sleepMinutes", monday, last),
    restingHeartRate: wellnessMean(input.wellness, "restingHeartRate", monday, last),
    hrv: hrvRows(input.wellness, monday, last),
    doms: wellnessMean(input.wellness, "doms", monday, last),
    waterMl: wellnessMean(input.wellness, "waterMl", monday, last),
  };
}

function healthOf(input: ReportInput, monday: IsoDate, sunday: IsoDate): Health | null {
  const week = sortHealth(input.health.filter((m) => inRange(m.day, monday, sunday)));
  if (week.length === 0) return null;
  const pressure = week.filter((m) => m.kind === "pressure");
  const glucose = week.filter((m) => m.kind === "glucose");
  const labs = week.filter((m) => m.kind === "labs");
  return {
    pressure: pressure[0] === undefined ? null : { count: pressure.length, last: pressure[0] },
    glucose: glucose[0] === undefined ? null : { count: glucose.length, last: glucose[0] },
    labs: labs.length === 0 ? null : { count: labs.length, results: labs.reduce((sum, m) => sum + m.results.length, 0) },
  };
}

function spendingOf(input: ReportInput, monday: IsoDate, sunday: IsoDate): Spending {
  const stock = spendBy(input.movements, input.foods, { from: monday, to: sunday }, "week");
  if (!stock.ok) return { status: "error" };
  const joined = addExtraSpend(stock.value, input.extraPurchases);
  if (!joined.ok) return { status: "error" };
  const { report, purchases } = joined.value;
  const aisles = spendBy(input.movements, input.foods, { from: monday, to: sunday }, "aisle");
  const names = new Map([...input.foods].map(([id, food]) => [id, food.name]));
  const byAisle = aisles.ok ? aisles.value.groups.map((g): SpendRow => ({ aisle: g.key as Aisle | null, name: g.key ?? "", spent: g.spent, purchases: g.purchases })) : [];
  const foodsReport = spendBy(input.movements, input.foods, { from: monday, to: sunday }, "food");
  const byFood = (foodsReport.ok ? foodsReport.value.groups : []).map((g): SpendRow => ({ aisle: input.foods.get(g.key ?? "")?.aisle ?? null, name: names.get(g.key ?? "") ?? "", spent: g.spent, purchases: g.purchases }));
  return { status: "ready", byAisle, byFood, purchases: report.groups.reduce((sum, g) => sum + g.purchases, 0) + stock.value.unpriced.count + purchases, total: report.total, unpriced: report.unpriced.count };
}

function habitsOf(input: ReportInput, monday: IsoDate, today: IsoDate): Habits {
  const weighed = new Set(input.weighIns.map((w) => w.day));
  const wellnessDays = new Set(input.wellness.map((w) => w.day));
  const eaten = new Set(input.meals.map((m) => m.day));
  const log = buildLog(input.sessions, input.activities);
  const trained = new Set(log.entries.map((e) => e.day));
  const days: HabitDay[] = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i);
    const meals = eaten.has(day);
    return {
      day,
      future: day > today,
      skipped: !meals && input.skippedDays.has(day),
      checkin: weighed.has(day) || wellnessDays.has(day),
      meals,
      workout: trained.has(day),
    };
  });
  const lastDay = addDays(monday, 6) < today ? addDays(monday, 6) : today;
  const series = ([4, 12] as const).map((weeks): HabitWindow => {
    const from = addDays(lastDay, -(weeks * 7 - 1));
    const within = (set: ReadonlySet<IsoDate>): number => [...set].filter((day) => inRange(day, from, lastDay)).length;
    return { weeks, days: weeks * 7, checkinDays: within(new Set([...weighed, ...wellnessDays])), mealDays: within(eaten), workoutDays: within(trained) };
  });
  return {
    series,
    days,
    checkins: days.filter((d) => d.checkin).length,
    mealDays: days.filter((d) => d.meals).length,
    workoutDays: days.filter((d) => d.workout).length,
  };
}

export function buildWeekReport(input: ReportInput): WeekReport {
  const monday = mondayOf(input.week);
  const sunday = addDays(monday, 6);
  const last = sunday < input.today ? sunday : input.today;
  const elapsed = monday > input.today ? 0 : daysBetween(monday, last) + 1;
  return {
    monday,
    sunday,
    current: inRange(input.today, monday, sunday),
    elapsed,
    nutrition: nutritionOf(input, monday, last, elapsed),
    training: trainingOf(input, monday, sunday, elapsed),
    body: bodyOf(input, monday, last, elapsed),
    health: healthOf(input, monday, sunday),
    spending: spendingOf(input, monday, sunday),
    habits: habitsOf(input, monday, input.today),
    photos: input.photoDays.filter((day) => inRange(day, monday, sunday)).length,
  };
}

/** True when the week has nothing recorded at all: the screen then invites to record instead of showing empty cards. */
export function isEmptyWeek(report: WeekReport): boolean {
  const h = report.habits;
  return h.checkins === 0 && h.mealDays === 0 && h.workoutDays === 0 && report.health === null && report.training.planned === 0 && report.spending.status === "ready" && report.spending.purchases === 0;
}
