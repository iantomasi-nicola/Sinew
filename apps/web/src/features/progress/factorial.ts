import {
  addDays,
  intakeSeries,
  oneSourcePerSession,
  type Activity,
  type DailySteps,
  type Food,
  type IsoDate,
  type MealLogEntry,
  type Recipe,
  type WorkoutSession,
} from "@sinew/domain";
import { neatFromSteps, sessionEnergy, tdeeFactorial, type Issue, type SessionKind } from "@sinew/science";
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

export function sessionKind(sport: string): SessionKind {
  const key = sport.trim().toLowerCase();
  if (key === "running") return "running";
  return ON_FOOT.has(key) ? "on-foot" : "other";
}

export interface SessionCounts {
  /** Runs estimated with the running model (SCI-EN-07). */
  readonly runningModel: number;
  /** Sessions estimated from the kcal the watch reported (SCI-EN-04). */
  readonly device: number;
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
    };

/** The registry switches (docs/SCIENTIFIC_METHODS.md): the factorial form of SCI-EN-06 and the running model SCI-EN-07. */
export interface FactorialSwitches {
  readonly factorial: boolean;
  readonly runningModel: boolean;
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
  const stepsByDay = new Map(input.steps.map((s) => [s.day, s.steps]));

  const totals = { tdee: 0, neat: 0, eat: 0, tef: 0 };
  const counts = { runningModel: 0, device: 0, uncounted: 0 };
  let days = 0;
  for (const point of intake.value.days) {
    const day = point.day;
    const steps = stepsByDay.get(day);
    if (steps === undefined) continue;
    let eat = 0;
    let excludedSteps = 0;
    const dayCounts = { runningModel: 0, device: 0, uncounted: 0 };
    const activities = merged.value.kept.filter((a) => a.day === day);
    for (const a of activities) {
      const e = sessionEnergy(
        {
          kind: sessionKind(a.sport),
          durationMin: a.durationSeconds / 60,
          weightKg,
          rmrKcalPerDay: rmr,
          ...(a.distanceMeters === undefined ? {} : { distanceM: a.distanceMeters }),
          ...(a.energyKcal === undefined ? {} : { deviceKcal: a.energyKcal }),
        },
        { runningModelEnabled: input.switches.runningModel },
      );
      if (e.status === "invalid") return { status: "invalid", issues: e.issues };
      excludedSteps += e.value.excludedSteps;
      if (e.value.basis === "none") dayCounts.uncounted += 1;
      else {
        eat += e.value.net.value;
        if (e.value.basis === "running-model") dayCounts.runningModel += 1;
        else dayCounts.device += 1;
      }
    }
    // Live sessions of Sinew (strength, calisthenics) carry no energy and have no verified MET: said, never guessed.
    dayCounts.uncounted += input.sessions.filter((s) => todayOf(s.startedAtMs) === day && !coveredByActivity(s, day, activities)).length;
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
    counts.uncounted += dayCounts.uncounted;
  }
  if (days === 0) return { status: "no-steps" };
  return { status: "ok", days, tdee: totals.tdee / days, neat: totals.neat / days, eat: totals.eat / days, tef: totals.tef / days, sessions: counts };
}
