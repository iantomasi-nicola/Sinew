import { addDays, isIsoDate, type IsoDate, type MealLogEntry, type PlanItem, type PlannedWorkout, type RaceGoal } from "@sinew/domain";
import { mondayOf } from "../mealplan/mealplan";
import type { Entry } from "../training/log";

/*
  The pure half of «Calendario». Nothing is stored and nothing is written: every mark is derived again from the records the other screens own
  (the plan, the meal log, the training plan, the training log, the races, the declared «I record nothing» days). Counts are of things, never
  of calories: a day with nothing planned is «none», never a day of zero.
*/

export type MealState = "none" | "planned" | "partial" | "done" | "logged";
export type WorkoutState = "none" | "planned" | "done" | "missed" | "extra";

export interface DayMarks {
  readonly day: IsoDate;
  readonly meals: { readonly planned: number; readonly eaten: number; readonly extra: number; readonly state: MealState };
  readonly workouts: { readonly planned: readonly PlannedWorkout[]; readonly done: readonly Entry[]; readonly state: WorkoutState };
  readonly races: readonly RaceGoal[];
  /** The person declared «today I record nothing» (a statement, not a gap). */
  readonly skipped: boolean;
}

export interface CalendarInput {
  readonly plan: readonly PlanItem[];
  readonly log: readonly MealLogEntry[];
  readonly workouts: readonly PlannedWorkout[];
  /** What was done: finished live sessions and activities of any source, already merged by the training log. */
  readonly done: readonly Entry[];
  readonly races: readonly RaceGoal[];
  readonly skipped: ReadonlySet<IsoDate>;
}

function group<T>(items: readonly T[], dayOf: (item: T) => IsoDate): Map<IsoDate, T[]> {
  const out = new Map<IsoDate, T[]>();
  for (const item of items) {
    const day = dayOf(item);
    const list = out.get(day);
    if (list === undefined) out.set(day, [item]);
    else list.push(item);
  }
  return out;
}

export function mealState(planned: number, eaten: number, extra: number): MealState {
  if (planned === 0) return extra > 0 ? "logged" : "none";
  if (eaten === 0) return "planned";
  return eaten < planned ? "partial" : "done";
}

/** A planned day with nothing done is «missed» only once the day is over. */
export function workoutState(planned: number, done: number, day: IsoDate, today: IsoDate): WorkoutState {
  if (planned === 0) return done > 0 ? "extra" : "none";
  if (done > 0) return "done";
  return day < today ? "missed" : "planned";
}

/** The marks of each day asked, from one pass over the records. */
export function buildMarks(days: readonly IsoDate[], input: CalendarInput, today: IsoDate): ReadonlyMap<IsoDate, DayMarks> {
  const plan = group(input.plan, (i) => i.day);
  const log = group(input.log, (e) => e.day);
  const workouts = group(input.workouts, (w) => w.day);
  const done = group(input.done, (e) => e.day);
  const races = group(input.races, (r) => r.day);
  const out = new Map<IsoDate, DayMarks>();
  for (const day of days) {
    const items = plan.get(day) ?? [];
    const logged = log.get(day) ?? [];
    const linked = new Set(logged.flatMap((e) => (e.plannedItemId === undefined ? [] : [e.plannedItemId])));
    const eaten = items.filter((i) => linked.has(i.id)).length;
    const extra = logged.filter((e) => e.plannedItemId === undefined || !items.some((i) => i.id === e.plannedItemId)).length;
    const planned = [...(workouts.get(day) ?? [])].sort((a, b) => (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99") || a.id.localeCompare(b.id));
    const finished = done.get(day) ?? [];
    out.set(day, {
      day,
      meals: { planned: items.length, eaten, extra, state: mealState(items.length, eaten, extra) },
      workouts: { planned, done: finished, state: workoutState(planned.length, finished.length, day, today) },
      races: races.get(day) ?? [],
      skipped: input.skipped.has(day),
    });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------------------------ grid

export type CalendarView = "month" | "week";

/** The first day of the month of `day`. */
export const firstOfMonth = (day: IsoDate): IsoDate => `${day.slice(0, 7)}-01` as IsoDate;

/** `day` moved by whole months, on the 1st (the month is what matters, the day of the month is not carried over). */
export function shiftMonth(day: IsoDate, months: number): IsoDate {
  const index = Number(day.slice(0, 4)) * 12 + (Number(day.slice(5, 7)) - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01` as IsoDate;
}

/** The weeks (Monday to Sunday) that cover the month of `day`: five or six rows of seven days. */
export function monthGrid(day: IsoDate): readonly (readonly IsoDate[])[] {
  const first = firstOfMonth(day);
  const last = addDays(shiftMonth(day, 1), -1);
  const rows: IsoDate[][] = [];
  for (let start = mondayOf(first); start <= last; start = addDays(start, 7)) rows.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
  return rows;
}

export function weekDays(day: IsoDate): readonly IsoDate[] {
  const monday = mondayOf(day);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export const sameMonth = (a: IsoDate, b: IsoDate): boolean => a.slice(0, 7) === b.slice(0, 7);

// -------------------------------------------------------------------------------------------------------------------- url

export interface Place {
  readonly view: CalendarView;
  /** Any day of the month or week shown. */
  readonly date: IsoDate;
  /** The day whose summary is open (a sheet, or the side panel on a desktop). */
  readonly day: IsoDate | null;
}

/** Tolerant: a bad value is the default (the month of today, no day open). */
export function parsePlace(params: URLSearchParams, today: IsoDate): Place {
  const view = params.get("view");
  const date = params.get("date");
  const day = params.get("day");
  return { view: view === "week" ? "week" : "month", date: date !== null && isIsoDate(date) ? date : today, day: day !== null && isIsoDate(day) ? day : null };
}

/** The query string for a place; the defaults are left out so the plain `/calendar` stays short. */
export function toSearch(place: { readonly view: CalendarView; readonly date: IsoDate; readonly day?: IsoDate | null }, today: IsoDate): string {
  const params = new URLSearchParams();
  if (place.view === "week") params.set("view", "week");
  if (place.date !== today) params.set("date", place.date);
  if (place.day !== undefined && place.day !== null) params.set("day", place.day);
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
}
