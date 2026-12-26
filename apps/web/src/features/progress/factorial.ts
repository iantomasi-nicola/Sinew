import {
  addDays,
  intakeSeries,
  oneSourcePerSession,
  type Activity,
  preferredSteps,
  type DailySteps,
  type Food,
  type IsoDate,
  type MealLogEntry,
  type Recipe,
  type WorkoutSession,
} from "@sinew/domain";
import { COMPENDIUM_SPORTS, neatFromSteps, sessionEnergy, tdeeFactorial, type CompendiumSport, type Issue, type SessionKind } from "@sinew/science";
import { todayOf } from "../pantry/kitchen";
import { SOURCE_PRIORITY } from "../training/log";

/**
 * The factorial daily need (SCI-EN-06, factorial form) over the last complete days: RMR + TEF + NEAT_net + EAT_net, every term from
 * `@sinew/science`. Pure: nothing is stored, so nothing in the history changes when a formula changes. A day without the device's step
 * count has no NEAT (unknown is not 0) and is left out of the mean; a session with no verified estimate is not counted and is said.
 */

/** Complete days averaged: yesterday and the six before (today is still going). */
export const FACTORIAL_DAYS = 7;

const ON_FOOT = new Set(["walking", "hiking"]);

type SessionEnergyValue = Extract<ReturnType<typeof sessionEnergy>, { readonly status: "ok" }>["value"];

export function sessionKind(sport: string): SessionKind {
  const key = sport.trim().toLowerCase();
  if (key === "running") return "running";
  return ON_FOOT.has(key) ? "on-foot" : "other";
}

/** The Compendium activity of a sport (the same keys as the training plans and intervals.icu's mapping); running has its own model. */
export function compendiumSport(sport: string): CompendiumSport | undefined {
  const key = sport.trim().toLowerCase();
  return COMPENDIUM_SPORTS.find((s) => s === key);
}

export interface SessionCounts {
  /** Runs estimated with the running model (SCI-EN-07). */
  readonly runningModel: number;
  /** Sessions estimated from the kcal the watch reported (SCI-EN-04). */
  readonly device: number;
  /** Sessions estimated from the MET of a Compendium 2024 code (SCI-EN-04). */
  readonly compendium: number;
  /** Sessions with no verified estimate: not counted, so the factorial need is a lower bound on those days. */
  readonly uncounted: number;
}

export type Factorial =
  | { readonly status: "disabled" }
  | { readonly status: "no-rmr" }
  /** No day of the window has the device's step count. */
  | { readonly status: "no-steps" }
  | { readonly status: "invalid"; readonly issues: readonly Issue[] }
  | { readonly status: "unreadable"; readonly reason: string }
  | {
      readonly status: "ok";
      /** Days of the window with steps, the only ones averaged. */
      readonly days: number;
      readonly tdee: number;
      readonly neat: number;
      readonly eat: number;
      readonly tef: number;
      readonly sessions: SessionCounts;
      /** The Compendium codes used in the window, by first use; empty when no session was estimated from the table. */
      readonly codes: readonly CompendiumUse[];
      /**
       * The mean daily EAT if every session with an unrecorded effort had taken the lightest, or the hardest, code of its activity
       * (the rest unchanged); `null` when no session has an unknown effort.
       */
      readonly effortRange: { readonly low: number; readonly high: number } | null;
    };

export interface CompendiumUse {
  readonly code: string;
  readonly met: number;
  readonly sessions: number;
}

/** The registry switches (docs/SCIENTIFIC_METHODS.md): the factorial form of SCI-EN-06, the running model SCI-EN-07, the Compendium table. */
export interface FactorialSwitches {
  readonly factorial: boolean;
  readonly runningModel: boolean;
  readonly compendium: boolean;
}

export interface FactorialInput {
  readonly switches: FactorialSwitches;
  readonly rmrKcalPerDay: number | null;
  readonly weightKg: number | null;
  readonly activities: readonly Activity[];
  readonly sessions: readonly WorkoutSession[];
  readonly steps: readonly DailySteps[];
  readonly meals: readonly MealLogEntry[];
  readonly foods: ReadonlyMap<string, Food>;
  readonly recipes: ReadonlyMap<string, Recipe>;
  readonly today: IsoDate;
}

const minuteOf = (ms: number): number => {
  const d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes();
};

/** A live session of Sinew that a recorded activity already covers (same day, overlapping by half of the shorter): the activity speaks for it. */
function coveredByActivity(session: WorkoutSession, day: IsoDate, activities: readonly Activity[]): boolean {
  const start = minuteOf(session.startedAtMs) * 60;
  const end = start + session.totalSeconds;
  return activities.some((a) => {
    if (a.day !== day || a.startMinute === undefined) return false;
    const aStart = a.startMinute * 60;
    const overlap = Math.min(end, aStart + a.durationSeconds) - Math.max(start, aStart);
    return overlap > 0 && overlap >= 0.5 * Math.min(session.totalSeconds, a.durationSeconds);
  });
}

export function factorialEnergy(input: FactorialInput): Factorial {
  if (!input.switches.factorial) return { status: "disabled" };
  if (input.rmrKcalPerDay === null || input.weightKg === null) return { status: "no-rmr" };
  const rmr = input.rmrKcalPerDay;
  const weightKg = input.weightKg;
  const last = addDays(input.today, -1);
  const first = addDays(input.today, -FACTORIAL_DAYS);
  const merged = oneSourcePerSession(input.activities, { sourcePriority: SOURCE_PRIORITY });
  if (!merged.ok) return { status: "invalid", issues: [{ field: "activities", code: "out_of_range", message: merged.error }] };
  const intake = intakeSeries(input.meals, first, last, input.foods, input.recipes);
  if (!intake.ok) return { status: "unreadable", reason: intake.error };
  const stepsByDay = new Map([...preferredSteps(input.steps)].map(([d, s]) => [d, s.steps]));

  const totals = { tdee: 0, neat: 0, eat: 0, tef: 0 };
  const counts = { runningModel: 0, device: 0, compendium: 0, uncounted: 0 };
  const codes = new Map<string, { code: string; met: number; sessions: number }>();
  let effortLowDelta = 0;
  let effortHighDelta = 0;
  let unknownEffort = false;
  let days = 0;
  for (const point of intake.value.days) {
    const day = point.day;
    const steps = stepsByDay.get(day);
    if (steps === undefined) continue;
    let eat = 0;
    let excludedSteps = 0;
    const dayCounts = { runningModel: 0, device: 0, compendium: 0, uncounted: 0 };
    const dayCodes: { code: string; met: number }[] = [];
    let dayLowDelta = 0;
    let dayHighDelta = 0;
    const activities = merged.value.kept.filter((a) => a.day === day);
    /** One session's estimate into the day: its energy, the basis it counts under, the code used and the effort band. */
    const tally = (value: SessionEnergyValue): void => {
      excludedSteps += value.excludedSteps;
      if (value.basis === "none") return void (dayCounts.uncounted += 1);
      eat += value.net.value;
      if (value.basis === "running-model") return void (dayCounts.runningModel += 1);
      if (value.basis === "device") return void (dayCounts.device += 1);
      dayCounts.compendium += 1;
      dayCodes.push({ code: value.choice.entry.code, met: value.choice.entry.met });
      const band = value.net.uncertainty;
      if (band?.kind === "range") {
        dayLowDelta += band.low - value.net.value;
        dayHighDelta += band.high - value.net.value;
      }
    };
    for (const a of activities) {
      const compendium = compendiumSport(a.sport);
      const e = sessionEnergy(
        {
          kind: sessionKind(a.sport),
          ...(compendium === undefined ? {} : { compendium }),
          durationMin: a.durationSeconds / 60,
          weightKg,
          rmrKcalPerDay: rmr,
          ...(a.distanceMeters === undefined ? {} : { distanceM: a.distanceMeters }),
          ...(a.energyKcal === undefined ? {} : { deviceKcal: a.energyKcal }),
        },
        { runningModelEnabled: input.switches.runningModel, compendiumEnabled: input.switches.compendium },
      );
      if (e.status === "invalid") return { status: "invalid", issues: e.issues };
      tally(e.value);
    }
    // A live session of Sinew carries no energy, only the sport of its plan: with a sport the Compendium knows it takes that code, for its
    // active time (pauses are not training). Without one, or with a sport the table does not have, it is said as «not counted», never guessed.
    for (const live of input.sessions) {
      if (todayOf(live.startedAtMs) !== day || coveredByActivity(live, day, activities)) continue;
      const compendium = live.sport === undefined ? undefined : compendiumSport(live.sport);
      if (live.sport === undefined || compendium === undefined) {
        dayCounts.uncounted += 1;
        continue;
      }
      const e = sessionEnergy(
        { kind: sessionKind(live.sport), compendium, durationMin: live.activeSeconds / 60, weightKg, rmrKcalPerDay: rmr },
        { runningModelEnabled: input.switches.runningModel, compendiumEnabled: input.switches.compendium },
      );
      if (e.status === "invalid") return { status: "invalid", issues: e.issues };
      tally(e.value);
    }
    const neat = neatFromSteps({ steps, weightKg, rmrKcalPerDay: rmr, excluded: { kind: "steps", steps: Math.min(excludedSteps, 200000) } });
    if (neat.status === "invalid") return { status: "invalid", issues: neat.issues };
    const kcal = point.totals !== null && point.totals.nutrients.kcal.coverage === 1 ? point.totals.nutrients.kcal.total : null;
    const tdee = tdeeFactorial({ rmrKcalPerDay: rmr, neatNetKcal: neat.value.net.value, eatNetKcal: eat, intakeKcal: kcal });
    if (tdee.status === "invalid") return { status: "invalid", issues: tdee.issues };
    days += 1;
    totals.tdee += tdee.value.tdee.value;
    totals.neat += neat.value.net.value;
    totals.eat += eat;
    totals.tef += tdee.value.tef.value;
    counts.runningModel += dayCounts.runningModel;
    counts.device += dayCounts.device;
    counts.compendium += dayCounts.compendium;
    counts.uncounted += dayCounts.uncounted;
    for (const used of dayCodes) {
      const row = codes.get(used.code) ?? { code: used.code, met: used.met, sessions: 0 };
      row.sessions += 1;
      codes.set(used.code, row);
    }
    if (dayLowDelta !== 0 || dayHighDelta !== 0) unknownEffort = true;
    effortLowDelta += dayLowDelta;
    effortHighDelta += dayHighDelta;
  }
  if (days === 0) return { status: "no-steps" };
  const eat = totals.eat / days;
  return {
    status: "ok",
    days,
    tdee: totals.tdee / days,
    neat: totals.neat / days,
    eat,
    tef: totals.tef / days,
    sessions: counts,
    codes: [...codes.values()],
    effortRange: unknownEffort ? { low: eat + effortLowDelta / days, high: eat + effortHighDelta / days } : null,
  };
}
