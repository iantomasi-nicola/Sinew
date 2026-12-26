import { energyEquivalentKg } from "@sinew/science";
import { addDays, createGoal, weightSeries, type DietReport, type Goal, type GoalKind, type IsoDate, type Result } from "@sinew/domain";
import type { WeighInRow } from "../checkin/records";
import type { Observed } from "./energy";

/**
 * Descriptive arithmetic for Progress, with no physiological formula behind it (nothing here belongs in the registry
 * docs/SCIENTIFIC_METHODS.md): the body-mass index as the plain ratio kg/m², the weekly energy balance as a difference
 * of two numbers the registry already defines, and the values a goal is measured on.
 */

/** BMI = weight / height². Defined as arithmetic; what it means for a person is not decided here. */
export function bodyMassIndex(weightKg: number, heightCm: number): number | null {
  if (!(weightKg > 0) || !(heightCm > 0)) return null;
  const m = heightCm / 100;
  return weightKg / (m * m);
}

/** A weekly balance needs this many days of the 7 with a diary (an engineering choice, shown as a rule on screen). */
export const BALANCE_MIN_DAYS = 4;
export const BALANCE_DAYS = 7;

export type WeeklyBalance =
  | {
      readonly status: "ok";
      /** Mean intake of the diary days minus the observed daily need, kcal/day (positive = surplus). */
      readonly kcalPerDay: number;
      readonly tdeeKcal: number;
      readonly loggedDays: number;
      /** Surplus (+) or deficit (-) summed over the diary days only, kcal: the days without food are not part of it. */
      readonly totalKcal: number;
      /** The same energy as kg of body weight at the registry's density (SCI-EN-06): an energy equivalence, not fat lost. */
      readonly equivalentKg: { readonly value: number; readonly low: number; readonly high: number };
    }
  /** The observed TDEE (SCI-EN-06) is not available yet: no number, never an assumed need. */
  | { readonly status: "no-tdee" }
  | { readonly status: "few-days"; readonly loggedDays: number }
  /** Some foods of the diary have no energy: the mean would be a lower bound. */
  | { readonly status: "incomplete"; readonly loggedDays: number };

/** The week's intake against the need observed by the registry's identity; shows nothing when either side is missing. */
export function weeklyBalance(week: DietReport, observed: Observed): WeeklyBalance {
  if (observed.status !== "ok") return { status: "no-tdee" };
  if (week.loggedDays < BALANCE_MIN_DAYS) return { status: "few-days", loggedDays: week.loggedDays };
  const kcal = week.averages.kcal;
  if (kcal.perDay === null || !kcal.reliable) return { status: "incomplete", loggedDays: week.loggedDays };
  const kcalPerDay = kcal.perDay - observed.tdee.value;
  const totalKcal = kcalPerDay * week.loggedDays;
  const kg = energyEquivalentKg(totalKcal);
  if (kg.status !== "ok") return { status: "incomplete", loggedDays: week.loggedDays };
  return { status: "ok", kcalPerDay, tdeeKcal: observed.tdee.value, loggedDays: week.loggedDays, totalKcal, equivalentKg: kg.value };
}

/** Body goals a person can set here: the two the weigh-in carries. */
export const BODY_GOAL_KINDS = ["weight", "body-fat"] as const satisfies readonly GoalKind[];
export type BodyGoalKind = (typeof BODY_GOAL_KINDS)[number];
export const GOAL_UNIT: Readonly<Record<BodyGoalKind, string>> = { weight: "kg", "body-fat": "%" };

export function isBodyGoal(goal: Goal): goal is Goal & { readonly kind: BodyGoalKind } {
  return (BODY_GOAL_KINDS as readonly GoalKind[]).includes(goal.kind);
}

/**
 * The value of each day a goal is measured on, weight or body fat, by the domain's daily series: one reading a day, none marked out of
 * protocol, the check-in before intervals.icu. A body fat of 0 % is a missing reading, not a value (it would meet any goal of losing fat).
 */
export function goalValues(kind: BodyGoalKind, rows: readonly WeighInRow[], from: IsoDate, to: IsoDate): ReadonlyMap<IsoDate, number> {
  const readings = rows.flatMap(({ weighIn }) => {
    const value = kind === "weight" ? weighIn.weightKg : weighIn.bodyFatPercent;
    return value !== undefined && value > 0 ? [{ ...weighIn, weightKg: value }] : [];
  });
  const out = new Map<IsoDate, number>();
  const series = weightSeries(readings, from, to);
  if (series.ok) for (const p of series.value) if (p.weightKg !== null) out.set(p.day, p.weightKg);
  return out;
}

/** How far back a starting value is looked for: ten years, the longest range the domain's series walks. */
const START_LOOKBACK_DAYS = 3650;

/** Where the goal starts from: the latest value up to today that a goal can be measured on; `null` while there is none. */
export function startValue(kind: BodyGoalKind, rows: readonly WeighInRow[], today: IsoDate): { readonly value: number; readonly day: IsoDate } | null {
  const first = rows.reduce<IsoDate>((day, { weighIn }) => (weighIn.day < day ? weighIn.day : day), today);
  const oldest = addDays(today, -START_LOOKBACK_DAYS);
  const last = [...goalValues(kind, rows, first > oldest ? first : oldest, today)].at(-1);
  return last === undefined ? null : { day: last[0], value: last[1] };
}

export type NewGoalError = "no-start" | "same-as-start" | "bad-target" | "bad-deadline";

/** A goal from what the form holds. The direction follows from where the person is and where they want to be. */
export function newGoal(args: {
  readonly id: string;
  readonly kind: BodyGoalKind;
  readonly target: number | null;
  readonly deadline: IsoDate | null;
  readonly rows: readonly WeighInRow[];
  readonly today: IsoDate;
}): Result<Goal, NewGoalError> {
  const start = startValue(args.kind, args.rows, args.today);
  if (start === null) return { ok: false, error: "no-start" };
  if (args.target === null || !(args.target > 0) || (args.kind === "body-fat" && args.target >= 100)) return { ok: false, error: "bad-target" };
  if (args.target === start.value) return { ok: false, error: "same-as-start" };
  if (args.deadline !== null && args.deadline < args.today) return { ok: false, error: "bad-deadline" };
  const made = createGoal({
    id: args.id,
    kind: args.kind,
    direction: args.target < start.value ? "decrease" : "increase",
    target: args.target,
    unit: GOAL_UNIT[args.kind],
    ...(args.deadline === null ? {} : { deadline: args.deadline }),
    startValue: start.value,
    startDay: start.day,
  });
  return made.ok ? made : { ok: false, error: "bad-target" };
}
