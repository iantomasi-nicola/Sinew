import {
  addDays,
  daysBetween,
  intakeSeries,
  weightSeries,
  type Food,
  type IsoDate,
  type MealLogEntry,
  type Recipe,
  type WeighIn,
} from "@sinew/domain";
import {
  observedTdee,
  QUALITY_MIN_DIARY_SHARE,
  QUALITY_MIN_WEIGH_INS,
  rmrFromWeight,
  type Issue,
  type Quantity,
  type WeighIn as ScienceWeighIn,
} from "@sinew/science";
import { ageOn, type Profile } from "./profile";
import { weightTrend, TREND_WINDOW_DAYS } from "./trend";

/**
 * What the energy screen shows, and only what the scientific registry (docs/SCIENTIFIC_METHODS.md) defines through
 * `@sinew/science`: RMR (SCI-EN-01) and the TDEE observed from weight and recorded intake (SCI-EN-06, identity).
 * The factorial TDEE needs the exercise term (SCI-EN-04), which needs the Compendium MET table that is not imported
 * yet (backlog SNW-312): it is reported as unavailable, never approximated.
 */

/** Windows tried for the observed TDEE, longest first (registry: at least 14 days, default 28). */
export const OBSERVED_WINDOWS = [28, 14] as const;

export type Rmr =
  | { readonly status: "no-profile" }
  | { readonly status: "no-weight" }
  | { readonly status: "no-age" }
  | { readonly status: "invalid"; readonly issues: readonly Issue[] }
  | {
      readonly status: "ok";
      readonly rmr: Quantity<"kcal/d">;
      /** The weight the equation was given: the mean of the last 7 days. */
      readonly weightKg: number;
      readonly ageYears: number;
    };

/** RMR from the profile and the 7-day mean weight. Nothing is assumed: a missing input says which one. */
export function restingEnergy(profile: Profile | null, weighIns: readonly WeighIn[], today: IsoDate): Rmr {
  if (profile === null) return { status: "no-profile" };
  const trend = weightTrend(weighIns, today, TREND_WINDOW_DAYS);
  const weightKg = trend.ok ? trend.value.currentAverage : null;
  if (weightKg === null) return { status: "no-weight" };
  const ageYears = ageOn(profile.birthDate, today);
  if (ageYears === null) return { status: "no-age" };
  const result = rmrFromWeight({ sex: profile.sex, weightKg, heightM: profile.heightCm / 100, ageYears });
  if (result.status === "invalid") return { status: "invalid", issues: result.issues };
  return { status: "ok", rmr: result.value, weightKg, ageYears };
}

export interface ObservedNeeds {
  readonly windowDays: number;
  readonly weighIns: number;
  readonly diaryDays: number;
  readonly needWeighIns: number;
  readonly needDiaryDays: number;
}

export type Observed =
  | {
      readonly status: "ok";
      readonly tdee: Quantity<"kcal/d">;
      readonly slope: Quantity<"kg/d">;
      readonly counts: ObservedNeeds;
      readonly meanIntakeKcal: number;
    }
  /** The registry's quality rules are not met yet: the counts say how far. */
  | { readonly status: "insufficient"; readonly counts: ObservedNeeds }
  | { readonly status: "invalid"; readonly issues: readonly Issue[] }
  /** The diary could not be read (a meal points to a food that is gone). */
  | { readonly status: "unreadable"; readonly reason: string };

interface WindowData {
  readonly counts: ObservedNeeds;
  readonly points: readonly ScienceWeighIn[];
  readonly meanIntakeKcal: number | null;
}

function windowData(
  weighIns: readonly WeighIn[],
  entries: readonly MealLogEntry[],
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
  today: IsoDate,
  windowDays: number,
): WindowData | string {
  const start = addDays(today, -(windowDays - 1));
  const weights = weightSeries(weighIns, start, today);
  if (!weights.ok) return weights.error;
  const intake = intakeSeries(entries, start, today, foods, recipes);
  if (!intake.ok) return intake.error;
  const points: ScienceWeighIn[] = [];
  for (const p of weights.value) if (p.weightKg !== null) points.push({ day: daysBetween(start, p.day), kg: p.weightKg });
  // A diary day counts only when every food of it has its energy: a lower bound would bias the balance.
  const complete = intake.value.days.flatMap((d) => (d.totals !== null && d.totals.nutrients.kcal.coverage === 1 ? [d.totals.nutrients.kcal.total] : []));
  return {
    counts: {
      windowDays,
      weighIns: points.length,
      diaryDays: complete.length,
      needWeighIns: QUALITY_MIN_WEIGH_INS,
      needDiaryDays: Math.ceil(QUALITY_MIN_DIARY_SHARE * windowDays),
    },
    points,
    meanIntakeKcal: complete.length === 0 ? null : complete.reduce((s, v) => s + v, 0) / complete.length,
  };
}

/**
 * TDEE observed over the longest window that meets the registry's quality rules (28 days, then 14). When none does,
 * the counts of the shortest window are returned, so the screen can say what is missing.
 */
export function observedEnergy(
  weighIns: readonly WeighIn[],
  entries: readonly MealLogEntry[],
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
  today: IsoDate,
): Observed {
  let shortest: ObservedNeeds | null = null;
  for (const windowDays of OBSERVED_WINDOWS) {
    const data = windowData(weighIns, entries, foods, recipes, today, windowDays);
    if (typeof data === "string") return { status: "unreadable", reason: data };
    shortest = data.counts;
    if (data.meanIntakeKcal === null || data.meanIntakeKcal <= 0) continue;
    const result = observedTdee({
      windowDays,
      weighIns: data.points,
      diaryDays: data.counts.diaryDays,
      meanIntakeKcal: data.meanIntakeKcal,
    });
    if (result.status === "ok") return { status: "ok", tdee: result.value.tdee, slope: result.value.slope, counts: data.counts, meanIntakeKcal: data.meanIntakeKcal };
    if (result.issues.some((i) => i.code !== "insufficient_quality")) return { status: "invalid", issues: result.issues };
  }
  return { status: "insufficient", counts: shortest as ObservedNeeds };
}

export type Target =
  | { readonly status: "no-tdee" }
  | { readonly status: "no-goal" }
  | {
      readonly status: "ok";
      /** The daily need plus the person's own choice. */
      readonly kcalPerDay: number;
      readonly offsetKcal: number;
    };

/**
 * The energy target: the observed daily need (registry: the adapted TDEE is what targets use) plus the distance the
 * person chose in the profile. The distance is theirs; the registry has no rule for deficit or surplus.
 */
export function energyTarget(observed: Observed, profile: Profile | null): Target {
  if (observed.status !== "ok") return { status: "no-tdee" };
  if (profile === null || profile.energyOffsetKcal === undefined) return { status: "no-goal" };
  return { status: "ok", kcalPerDay: observed.tdee.value + profile.energyOffsetKcal, offsetKcal: profile.energyOffsetKcal };
}
