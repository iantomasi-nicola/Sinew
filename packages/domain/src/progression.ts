import type { ExerciseSession } from "./exercises";

/**
 * Load progression for one exercise (SCI-TR-05 in `docs/SCIENTIFIC_METHODS.md`): double progression with an effort check.
 *
 * The person works inside a repetition range (for example 6-10). While the sets stay below the top of the range the load does not
 * move and the aim is one more repetition. When EVERY done set of the last session reached the top of the range, the load goes up
 * by 2-10 % (ACSM 2009: «2-10% increase in load when the individual can perform the current workload for one to two repetitions
 * over the desired number»), never less than one step of the person's plates (default 2 kg: SNW-112), and the reps start again from
 * the bottom of the range. The effort recorded in the last session (RIR, Zourdos 2016) can only HOLD a rise back: a last set with
 * no repetition left (RIR 0) is a limit set, not a sign that more load is due. The rule never lowers a load by itself.
 * Pure: the output is a suggestion; the person decides.
 */

export type ProgressionRule = Readonly<{
  /** The repetition range of the work sets: `min` ≤ `max`, whole numbers ≥ 1. */
  repMin: number;
  repMax: number;
  /** The smallest load change available (plates), in kg. */
  stepKg: number;
}>;

export const DEFAULT_PROGRESSION: ProgressionRule = { repMin: 6, repMax: 10, stepKg: 2 };

/** ACSM 2009: the increase is a proportion between these two. */
export const INCREASE_MIN = 0.02;
export const INCREASE_MAX = 0.1;

export type Suggestion =
  /** No set recorded with repetitions: nothing to base a suggestion on. */
  | Readonly<{ kind: "no-data" }>
  /** Raise the load and start again from `reps`. */
  | Readonly<{ kind: "increase-load"; fromKg: number; toKg: number; reps: number }>
  /** Same load, aim at `reps` per set (one more than the weakest set of the last session, never beyond the top). */
  | Readonly<{ kind: "add-reps"; loadKg: number | null; reps: number }>
  /** The top of the range is reached but the effort says wait: repeat the session. */
  | Readonly<{ kind: "repeat"; loadKg: number | null; reps: number; reason: "limit-set" | "step-too-large" }>;

export function isValidRule(rule: ProgressionRule): boolean {
  return Number.isInteger(rule.repMin) && Number.isInteger(rule.repMax) && rule.repMin >= 1 && rule.repMin <= rule.repMax && rule.stepKg > 0 && Number.isFinite(rule.stepKg);
}

/** The next load: 2 % rounded UP to the step, at least one step; `null` when even that exceeds 10 % (light loads: add reps instead). */
const maxOf = (a: number, b: number): number => (a > b ? a : b);
const minOf = (values: readonly number[]): number => values.reduce((m, v) => (v < m ? v : m), values[0] ?? 0);
/** Smallest whole number ≥ x, for x ≥ 0. */
const ceilPos = (x: number): number => (x % 1 === 0 ? x : x - (x % 1) + 1);

export function nextLoad(loadKg: number, stepKg: number): number | null {
  const steps = maxOf(1, ceilPos((loadKg * INCREASE_MIN) / stepKg - 1e-9));
  const increase = steps * stepKg;
  if (increase > loadKg * INCREASE_MAX + 1e-9) return null;
  return Number((loadKg + increase).toFixed(3));
}

/** What to do next time, from the last session of the exercise. */
export function suggestProgression(last: ExerciseSession | undefined, rule: ProgressionRule): Suggestion {
  if (last === undefined) return { kind: "no-data" };
  const sets = last.sets.filter((s) => s.reps !== undefined);
  if (sets.length === 0) return { kind: "no-data" };
  const reps = sets.map((s) => s.reps ?? 0);
  const weakest = minOf(reps);
  const loadKg = last.top.loadKg ?? null;
  if (weakest < rule.repMax) return { kind: "add-reps", loadKg, reps: maxOf(rule.repMin, weakest + 1) };
  // Every set reached the top of the range.
  const final = sets[sets.length - 1];
  if (final?.rir === 0) return { kind: "repeat", loadKg, reps: rule.repMax, reason: "limit-set" };
  if (loadKg === null || loadKg <= 0) return { kind: "add-reps", loadKg, reps: rule.repMax + 1 };
  const to = nextLoad(loadKg, rule.stepKg);
  if (to === null) return { kind: "repeat", loadKg, reps: rule.repMax, reason: "step-too-large" };
  return { kind: "increase-load", fromKg: loadKg, toKg: to, reps: rule.repMin };
}
