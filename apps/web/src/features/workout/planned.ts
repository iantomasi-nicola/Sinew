import { plannedWorkoutFromData, type StoredRecord } from "@sinew/data";
import { addDays, isIsoDate, type IsoDate, type PlannedWorkout, type Step, type Workout } from "@sinew/domain";

export const PLANNED_WORKOUTS = "planned_workouts";

/** How many days back a planned workout is still offered: one missed yesterday can be done today. */
export const LATE_DAYS = 3;
/** The most workouts the list shows. */
export const MAX_LISTED = 20;

/** Today as a calendar day of the device's own time zone. */
export function localDay(nowMs: number): IsoDate {
  const d = new Date(nowMs);
  const text = `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (!isIsoDate(text)) throw new RangeError("not a calendar day");
  return text;
}

export type PlannedRead = Readonly<{ workouts: readonly PlannedWorkout[]; unreadable: number }>;

/** The planned workouts that can be started today (today, upcoming and the few days just missed), soonest first. Rows that fail the bridge are counted, never dropped silently. */
export function readPlanned(records: readonly StoredRecord[], today: IsoDate): PlannedRead {
  const earliest = addDays(today, -LATE_DAYS);
  const workouts: PlannedWorkout[] = [];
  let unreadable = 0;
  for (const record of records) {
    const made = plannedWorkoutFromData(record.data);
    if (!made.ok) unreadable += 1;
    else if (made.value.day >= earliest) workouts.push(made.value);
  }
  workouts.sort((a, b) => {
    const left = `${a.day}${a.startTime ?? ""}`;
    const right = `${b.day}${b.startTime ?? ""}`;
    return left < right ? -1 : left > right ? 1 : 0;
  });
  return { workouts: workouts.slice(0, MAX_LISTED), unreadable };
}

/** True when some strength step names no rest of its own, so the choice of a default rest matters. */
export function hasUnrestedStrength(workout: Workout): boolean {
  const walk = (steps: readonly Step[]): boolean =>
    steps.some((step) => {
      if (step.kind === "strength") return step.restSeconds === undefined;
      if (step.kind === "repeat" || step.kind === "circuit" || step.kind === "emom" || step.kind === "amrap") return walk(step.steps);
      return false;
    });
  return walk(workout.steps);
}
