import type { DataContext } from "@sinew/data";
import { copyDay as copyMealDay, err, moveMealDay, ok, type IsoDate, type PlanItem, type PlannedWorkout, type Result } from "@sinew/domain";
import { commit as commitMeals } from "../mealplan/actions";
import { changesBetween as mealChanges } from "../mealplan/mealplan";
import { commit as commitWorkouts } from "../training/actions";
import { changesBetween as workoutChanges, copyDay as copyWorkoutDay, moveDay } from "../training/training";

/*
  Move or copy a whole day from the calendar. NOTHING is decided here: the edit is the one the Meal Plan and the Training week already use
  (`moveMealDay` / `copyDay` of the domain, `moveDay` / `copyDay` of the training week), the write is their own `commit` (one atomic write,
  tombstones for what is removed), and «undo» is the same write the other way round (`changesBetween(after, before)`), like their history.
  What this adds is only the preview of what will happen, so the person decides before touching the plan.
*/

export type ShiftKind = "workouts" | "meals";
export type ShiftMode = "move" | "copy";

export interface ShiftPreview {
  /** How many things go to the other day (moved or copied). */
  readonly count: number;
  /** How many things the other day already holds: they stay, the new ones are added next to them. */
  readonly atTarget: number;
  /** Meals only: locked meals that a move leaves where they are. */
  readonly stay: number;
}

export interface Shift {
  readonly preview: ShiftPreview;
  readonly write: (ctx: DataContext) => Promise<Result<true, string>>;
  /** The same write the other way round: one step back. */
  readonly undo: (ctx: DataContext) => Promise<Result<true, string>>;
}

/** `same-day`: the target is the origin; `nothing`: the origin holds nothing of this kind; the rest are the codes of the plan operations (`locked`, ...). */
export type ShiftError = string;

export interface ShiftSource {
  readonly plan: readonly PlanItem[];
  readonly workouts: readonly PlannedWorkout[];
}

export function planShift(kind: ShiftKind, mode: ShiftMode, from: IsoDate, to: IsoDate, source: ShiftSource, newId: () => string): Result<Shift, ShiftError> {
  if (from === to) return err("same-day");
  if (kind === "meals") {
    const items = source.plan.filter((i) => i.day === from);
    if (items.length === 0) return err("nothing");
    const edited = mode === "move" ? moveMealDay(source.plan, from, to) : copyMealDay(source.plan, from, to, items.map(() => newId()));
    if (!edited.ok) return err(String(edited.error));
    const stay = mode === "move" ? items.filter((i) => i.locked === true).length : 0;
    if (mode === "move" && stay === items.length) return err("locked");
    return ok({
      preview: { count: items.length - stay, atTarget: source.plan.filter((i) => i.day === to).length, stay },
      write: (ctx) => commitMeals(ctx, mealChanges(source.plan, edited.value)),
      undo: (ctx) => commitMeals(ctx, mealChanges(edited.value, source.plan)),
    });
  }
  const items = source.workouts.filter((w) => w.day === from);
  if (items.length === 0) return err("nothing");
  const edited = mode === "move" ? moveDay(source.workouts, from, to) : copyWorkoutDay(source.workouts, from, to, items.map(() => newId()));
  if (!edited.ok) return err(String(edited.error));
  return ok({
    preview: { count: items.length, atTarget: source.workouts.filter((w) => w.day === to).length, stay: 0 },
    write: (ctx) => commitWorkouts(ctx, workoutChanges(source.workouts, edited.value)),
    undo: (ctx) => commitWorkouts(ctx, workoutChanges(edited.value, source.workouts)),
  });
}
