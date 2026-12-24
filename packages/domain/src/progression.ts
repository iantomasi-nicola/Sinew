import type { Step, Workout } from "./script";
import { exerciseKey, exerciseSessions, type ExerciseSession, type ExerciseSet } from "./exercises";

/**
 * Load progression for one exercise (SCI-TR-05 in `docs/SCIENTIFIC_METHODS.md`): double progression with an effort check.
 *
 * The person works inside a repetition range (for example 6-10). While the sets stay below the top of the range the load does not
 * move and the aim is one more repetition. When EVERY done set of the last session reached the top of the range, the load goes up
 * by 2-10 % (ACSM 2009: «2-10% increase in load when the individual can perform the current workload for one to two repetitions
 * over the desired number»), never less than one step of the person's plates (default 2 kg: SNW-112), and the reps start again from
 * the bottom of the range. The effort recorded in the last session (RIR or RPE, Zourdos 2016) can only HOLD a rise back: a last set
 * with no repetition left (RIR 0, or RPE 10 on the same scale where RPE = 10 − RIR) is a limit set, not a sign that more load is
 * due. The rule never lowers a load by itself.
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

/**
 * A set taken to the limit: no repetition in reserve. A recorded RIR wins; without it an RPE of 10 says the same thing on the
 * repetitions-in-reserve scale of Zourdos 2016 (RPE 10 = 0 RIR). A lower RPE, or no effort at all, says nothing (null is not 0).
 */
export function isLimitSet(set: Pick<ExerciseSet, "rir" | "rpe"> | undefined): boolean {
  if (set === undefined) return false;
  if (set.rir !== undefined) return set.rir === 0;
  return set.rpe !== undefined && set.rpe >= 10;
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
  if (isLimitSet(final)) return { kind: "repeat", loadKg, reps: rule.repMax, reason: "limit-set" };
  if (loadKg === null || loadKg <= 0) return { kind: "add-reps", loadKg, reps: rule.repMax + 1 };
  const to = nextLoad(loadKg, rule.stepKg);
  if (to === null) return { kind: "repeat", loadKg, reps: rule.repMax, reason: "step-too-large" };
  return { kind: "increase-load", fromKg: loadKg, toKg: to, reps: rule.repMin };
}

/** What the pre-start page and the plan say about one exercise of a workout: the last session's result and the suggestion for the next. */
export type ExerciseNext = Readonly<{
  key: string;
  name: string;
  /** The load the script prescribes now, in kg, when it gives one (a percentage or body weight is not a number of kg). */
  plannedKg?: number;
  /** When the exercise was last done; `null` when it never was (not 0). */
  lastAtMs: number | null;
  suggestion: Suggestion;
}>;

/**
 * The suggestion for each exercise of a workout (SNW-103/112), from the history: the SAME rule as the exercise page, one entry per
 * exercise (two spellings of one name are one), in the order of the workout. Nothing is written: it is advice shown next to the plan.
 */
export function nextTimeFor(exercises: readonly Readonly<{ name: string; plannedKg?: number }>[], sets: readonly ExerciseSet[], rule: ProgressionRule): readonly ExerciseNext[] {
  const seen = new Set<string>();
  const out: ExerciseNext[] = [];
  for (const e of exercises) {
    const key = exerciseKey(e.name);
    if (key === "" || seen.has(key)) continue;
    seen.add(key);
    const last = exerciseSessions(sets, key)[0];
    out.push({ key, name: e.name, ...(e.plannedKg === undefined ? {} : { plannedKg: e.plannedKg }), lastAtMs: last?.atMs ?? null, suggestion: suggestProgression(last, rule) });
  }
  return out;
}

/** The named strength exercises of a workout, in script order, with the load in kg the script prescribes (a percentage or body weight has no kg). */
export function workoutExercises(workout: Workout): readonly Readonly<{ name: string; plannedKg?: number }>[] {
  const out: { name: string; plannedKg?: number }[] = [];
  const walk = (steps: readonly Step[]): void => {
    for (const step of steps) {
      if (step.kind === "strength") {
        const kg = step.load !== undefined && "kg" in step.load ? step.load.kg : undefined;
        out.push({ name: step.exercise, ...(kg === undefined ? {} : { plannedKg: kg }) });
      } else if (step.kind === "repeat" || step.kind === "emom" || step.kind === "amrap" || step.kind === "circuit") walk(step.steps);
    }
  };
  walk(workout.steps);
  return out;
}
