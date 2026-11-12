import type { IsoDate } from "./calendar";
import type { PlannedWorkout } from "./trainingplan";

/*
  Pairing of planned workouts with workouts done, ONE by ONE (SNW-882). Pure: nothing is stored, and the same inputs always give the same pairs,
  whatever the order they arrive in.

  The rule, declared so it can be judged:
    1. A planned workout and a done one can be paired only on THE SAME DAY.
    2. They must be compatible: the sport is the same (compared without case or spaces); a done entry that carries no sport (a live session
       recorded in Sinew) is compatible with a strength-type plan (`strength`, `calisthenics`) or with a plan of the same title.
    3. A done entry pairs with at most one planned workout and the other way round (a second plan of the same day stays unpaired).
    4. Among the possible pairs the closest start times win (both times known); a pair with an unknown time ranks after any with times,
       then the ids decide, so the result never depends on the input order.
  An entry left over is «extra» (done off-programme); a plan left over is «unpaired» (missed once the day is over, planned before).
*/

/** What the pairing needs to know about something done: not a stored record, so sessions and activities of any source fit. */
export interface DoneWorkout {
  /** Stable key of the entry (kind and id), used to break ties. */
  readonly key: string;
  readonly day: IsoDate;
  /** `undefined` for a live session in Sinew, which has no sport of its own. */
  readonly sport?: string;
  readonly title?: string;
  /** Minutes from midnight of the start; negative or `undefined` when unknown. */
  readonly minute?: number;
}

export interface WorkoutPair<D extends DoneWorkout> {
  readonly planned: PlannedWorkout;
  /** `null` when nothing done covers this plan. */
  readonly done: D | null;
}

export interface WorkoutPairing<D extends DoneWorkout> {
  /** One row per planned workout, in day, time, id order. */
  readonly pairs: readonly WorkoutPair<D>[];
  /** Done entries that no plan covers. */
  readonly extra: readonly D[];
}

const STRENGTH = new Set(["strength", "calisthenics"]);
const norm = (text: string): string => text.trim().toLowerCase();

/** Whether `done` can be the realisation of `plan` (same day is checked by the caller). */
function compatible(plan: PlannedWorkout, done: DoneWorkout): boolean {
  if (done.sport !== undefined) return norm(done.sport) === norm(plan.sport);
  return STRENGTH.has(norm(plan.sport)) || (done.title !== undefined && norm(done.title) === norm(plan.title));
}

function startMinute(plan: PlannedWorkout): number | undefined {
  if (plan.startTime === undefined) return undefined;
  const hours = Number(plan.startTime.slice(0, 2));
  const minutes = Number(plan.startTime.slice(3, 5));
  return Number.isFinite(hours) && Number.isFinite(minutes) ? hours * 60 + minutes : undefined;
}

/** Distance in minutes between the start times; a large fixed rank when either is unknown, so any pair with times comes first. */
function distance(plan: PlannedWorkout, done: DoneWorkout): number {
  const a = startMinute(plan);
  const b = done.minute;
  return a === undefined || b === undefined || b < 0 ? 100_000 : (a > b ? a - b : b - a);
}

const byPlan = (a: PlannedWorkout, b: PlannedWorkout): number => a.day.localeCompare(b.day) || (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99") || a.id.localeCompare(b.id);

export function pairWorkouts<D extends DoneWorkout>(planned: readonly PlannedWorkout[], done: readonly D[]): WorkoutPairing<D> {
  const candidates: { readonly plan: PlannedWorkout; readonly done: D; readonly rank: number }[] = [];
  for (const plan of planned) for (const entry of done) if (plan.day === entry.day && compatible(plan, entry)) candidates.push({ plan, done: entry, rank: distance(plan, entry) });
  candidates.sort((a, b) => a.rank - b.rank || a.plan.id.localeCompare(b.plan.id) || a.done.key.localeCompare(b.done.key));
  const taken = new Map<string, D>();
  const used = new Set<string>();
  for (const c of candidates) {
    if (taken.has(c.plan.id) || used.has(c.done.key)) continue;
    taken.set(c.plan.id, c.done);
    used.add(c.done.key);
  }
  return {
    pairs: [...planned].sort(byPlan).map((plan) => ({ planned: plan, done: taken.get(plan.id) ?? null })),
    extra: [...done].filter((entry) => !used.has(entry.key)).sort((a, b) => a.day.localeCompare(b.day) || (a.minute ?? -1) - (b.minute ?? -1) || a.key.localeCompare(b.key)),
  };
}
