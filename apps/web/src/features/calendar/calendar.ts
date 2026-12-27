import { addDays, isIsoDate, pairWorkouts, type IsoDate, type MealLogEntry, type PlanItem, type PlannedWorkout } from "@sinew/domain";
import { mondayOf } from "../mealplan/mealplan";
import { doneOf, type Entry } from "../training/log";

/*
  The pure half of «Calendario». Nothing is stored and nothing is written: every mark is derived again from the records the other screens own
  (the plan, the meal log, the training plan, the training log, the declared «I record nothing» days). Counts are of things, never
  of calories: a day with nothing planned is «none», never a day of zero.
*/

export type MealState = "none" | "planned" | "partial" | "done" | "logged";
/** `partial`: some of the day's planned workouts were done and some were not (paired one by one, see `pairWorkouts`). */
export type WorkoutState = "none" | "planned" | "partial" | "done" | "missed" | "extra";

export interface DayMarks {
  readonly day: IsoDate;
  readonly meals: { readonly planned: number; readonly eaten: number; readonly extra: number; readonly state: MealState };
  readonly workouts: {
    readonly planned: readonly PlannedWorkout[];
    /** Everything done that day, paired or not. */
    readonly done: readonly Entry[];
    /** Each planned workout with the done entry that covers it (or `null`), in day order. */
    readonly pairs: readonly { readonly planned: PlannedWorkout; readonly done: Entry | null }[];
    /** Done that day but covering no plan: off-programme. */
    readonly extra: readonly Entry[];
    readonly state: WorkoutState;
  };
  /** The person declared «today I record nothing» (a statement, not a gap). */
  readonly skipped: boolean;
  /** A weigh-in or a wellness record exists for the day (the check-in was done). */
  readonly checkedIn: boolean;
}

export interface CalendarInput {
  readonly plan: readonly PlanItem[];
  readonly log: readonly MealLogEntry[];
  readonly workouts: readonly PlannedWorkout[];
  /** What was done: finished live sessions and activities of any source, already merged by the training log. */
  readonly done: readonly Entry[];
  readonly skipped: ReadonlySet<IsoDate>;
  /** Days with a weigh-in or a wellness record. */
  readonly checkedIn: ReadonlySet<IsoDate>;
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

/**
 * The day's state from how many planned workouts were covered by a done one (one by one, not «something was done»). Nothing planned is
 * `extra` when something was done and `none` otherwise; a planned workout nobody covered is `missed` only once the day is over.
 */
export function workoutState(planned: number, covered: number, extra: number, day: IsoDate, today: IsoDate): WorkoutState {
  if (planned === 0) return extra > 0 ? "extra" : "none";
  if (covered === planned) return "done";
  if (covered > 0) return "partial";
  return day < today ? "missed" : "planned";
}

/** How many days back (today included) a check-in is still expected; further back it is history, not a reminder. */
export const CHECKIN_REMIND_DAYS = 3;

/** A check-in is due when the day is today or one of the last two days, nothing was recorded and the person did not declare «I record nothing». */
export function checkinDue(marks: DayMarks, today: IsoDate): boolean {
  return !marks.checkedIn && !marks.skipped && marks.day <= today && marks.day > addDays(today, -CHECKIN_REMIND_DAYS);
}

/** The marks of each day asked, from one pass over the records. */
export function buildMarks(days: readonly IsoDate[], input: CalendarInput, today: IsoDate): ReadonlyMap<IsoDate, DayMarks> {
  const plan = group(input.plan, (i) => i.day);
  const log = group(input.log, (e) => e.day);
  const workouts = group(input.workouts, (w) => w.day);
  const done = group(input.done, (e) => e.day);
  const out = new Map<IsoDate, DayMarks>();
  for (const day of days) {
    const items = plan.get(day) ?? [];
    const logged = log.get(day) ?? [];
    const linked = new Set(logged.flatMap((e) => (e.plannedItemId === undefined ? [] : [e.plannedItemId])));
    const eaten = items.filter((i) => linked.has(i.id)).length;
    const extra = logged.filter((e) => e.plannedItemId === undefined || !items.some((i) => i.id === e.plannedItemId)).length;
    const planned = [...(workouts.get(day) ?? [])].sort((a, b) => (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99") || a.id.localeCompare(b.id));
    const finished = done.get(day) ?? [];
    const paired = pairWorkouts(planned, finished.map(doneOf));
    const covered = paired.pairs.filter((p) => p.done !== null).length;
    out.set(day, {
      day,
      meals: { planned: items.length, eaten, extra, state: mealState(items.length, eaten, extra) },
      workouts: {
        planned,
        done: finished,
        pairs: paired.pairs.map((p) => ({ planned: p.planned, done: p.done === null ? null : p.done.entry })),
        extra: paired.extra.map((d) => d.entry),
        state: workoutState(planned.length, covered, paired.extra.length, day, today),
      },
      skipped: input.skipped.has(day),
      checkedIn: input.checkedIn.has(day),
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
  /** The «move or copy» sheet of the open day is shown. */
  readonly shift: boolean;
}

/** Tolerant: a bad value is the default (the month of today, no day open). */
export function parsePlace(params: URLSearchParams, today: IsoDate): Place {
  const view = params.get("view");
  const date = params.get("date");
  const day = params.get("day");
  const openDay = day !== null && isIsoDate(day) ? day : null;
  return { view: view === "week" ? "week" : "month", date: date !== null && isIsoDate(date) ? date : today, day: openDay, shift: openDay !== null && params.get("act") === "shift" };
}

/** The query string for a place; the defaults are left out so the plain `/calendar` stays short. */
export function toSearch(place: { readonly view: CalendarView; readonly date: IsoDate; readonly day?: IsoDate | null; readonly shift?: boolean }, today: IsoDate): string {
  const params = new URLSearchParams();
  if (place.view === "week") params.set("view", "week");
  if (place.date !== today) params.set("date", place.date);
  if (place.day !== undefined && place.day !== null) {
    params.set("day", place.day);
    if (place.shift === true) params.set("act", "shift");
  }
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
}

/**
 * Where a key moves the open day (SNW-974): arrows step a day (left/right) or a week (up/down), PageUp/PageDown a month (a week in the week
 * view). A day that does not exist in the target month lands on its last day. `null` for any other key.
 */
export function keyTarget(key: string, current: IsoDate, view: CalendarView): IsoDate | null {
  switch (key) {
    case "ArrowLeft":
      return addDays(current, -1);
    case "ArrowRight":
      return addDays(current, 1);
    case "ArrowUp":
      return addDays(current, -7);
    case "ArrowDown":
      return addDays(current, 7);
    case "PageUp":
    case "PageDown": {
      const direction = key === "PageUp" ? -1 : 1;
      if (view === "week") return addDays(current, 7 * direction);
      const first = shiftMonth(current, direction);
      const last = addDays(shiftMonth(first, 1), -1);
      const wanted = addDays(first, Number(current.slice(8, 10)) - 1);
      return wanted > last ? last : wanted;
    }
    default:
      return null;
  }
}

/** Minimum travel of a swipe, in pixels, and how much more horizontal than vertical it must be. */
const SWIPE_DISTANCE = 60;
const SWIPE_RATIO = 2;

/** A horizontal swipe on the grid moves the period: left goes forward, right goes back; a short or mostly vertical one is a scroll or a tap. */
export function swipeStep(dx: number, dy: number): 1 | -1 | null {
  if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < SWIPE_RATIO * Math.abs(dy)) return null;
  return dx < 0 ? 1 : -1;
}
