import { addDays, type IsoDate } from "./calendar";
import { parseScript, workoutDuration, type Step } from "./script";
import type { PlannedWorkout } from "./trainingplan";
import type { Supplement, SupplementIntake } from "./supplement";
import { clockMinutes, dosesOn, groupByClock, isDueOn, OVERDUE_AFTER_MINUTES, resolveSupplementTime, type MealTimes, type Moment } from "./supplement-schedule";

/**
 * Reminders the person turned on: what is due now, and the same thing as weekly repeats for a calendar. Pure functions: whoever calls
 * them brings the moment of the last look and of this one, and shows (or writes to a file) what comes back.
 */

/** Something that has to be done again every so many days (body measures, health measures, progress photos, a running test). Rings at `clock` from `since` on, every day, until it is done. */
export type Cadence = Readonly<{ everyDays: number; clock: string; since: IsoDate }>;
export const CADENCE_KINDS = ["measures", "health", "photos", "runTest"] as const;
export type CadenceKind = (typeof CADENCE_KINDS)[number];
/** How long the person may want between two of them (days), by kind: the choices the screen offers. */
export const CADENCE_CHOICES: Readonly<Record<CadenceKind, readonly number[]>> = Object.freeze({ measures: [7, 14, 30], health: [7, 30, 90], photos: [14, 30, 60], runTest: [28, 42, 56, 84] });

/** Minutes before the start of a planned session. */
export const PRE_WORKOUT_LEADS = [60, 90, 120, 180] as const;
export type PreWorkout = Readonly<{ leadMinutes: (typeof PRE_WORKOUT_LEADS)[number]; which: "all" | "hard-or-long" }>;

export type ReminderSettings = Readonly<{
  /** One reminder per clock time for all the supplements due at it. */
  supplements: boolean;
  /** `HH:MM` of the daily check-in reminder, `null` when it is off. */
  checkin: string | null;
  /** `HH:MM` of the end-of-day reminder for the journal and «how you feel», `null` when it is off. */
  journal: string | null;
  /** `HH:MM` of the morning «muscle soreness?» reminder, `null` when it is off. */
  soreness: string | null;
  measures: Cadence | null;
  /** Blood pressure, glucose or blood tests: whatever the person follows. */
  health: Cadence | null;
  photos: Cadence | null;
  runTest: Cadence | null;
  /** The day the running test was last done: it is the person's word, there is no record of it elsewhere. */
  lastTest: IsoDate | null;
  /** A reminder before a planned session that has a start time. */
  preWorkout: PreWorkout | null;
}>;

export const NO_REMINDERS: ReminderSettings = Object.freeze({ supplements: false, checkin: null, journal: null, soreness: null, measures: null, health: null, photos: null, runTest: null, lastTest: null, preWorkout: null });

export const isReminderOn = (s: ReminderSettings): boolean => s.supplements || s.checkin !== null || s.journal !== null || s.soreness !== null || s.measures !== null || s.health !== null || s.photos !== null || s.runTest !== null || s.preWorkout !== null;

/** The last day each cadence was done, from the records (`null`: never). */
export type LastDone = Readonly<Record<CadenceKind, IsoDate | null>>;
export const NEVER_DONE: LastDone = Object.freeze({ measures: null, health: null, photos: null, runTest: null });

/** The first day it is due: `since`, or the day the interval after the last time ends, whichever is later. */
export function cadenceAnchor(cadence: Cadence, last: IsoDate | null): IsoDate {
  if (last === null) return cadence.since;
  const next = addDays(last, cadence.everyDays);
  return next > cadence.since ? next : cadence.since;
}

export type DueReminder = Readonly<
  | { kind: "supplements"; clock: string; names: readonly string[] }
  | { kind: "checkin" | "journal" | "soreness"; clock: string }
  | { kind: "measures"; clock: string }
  | { kind: "health"; clock: string }
  | { kind: "photos"; clock: string }
  | { kind: "runTest"; clock: string }
  | { kind: "preWorkout"; clock: string; title: string; startTime: string }
>;

/** Long: at least 90 minutes (the threshold of SCI-NU-05 for eating before and during). Hard: an interval in zone 4 or above, at 90 % or more of a reference, or at RPE 7 or more. An engineering choice, not a physiological claim. */
export const LONG_SESSION_SECONDS = 90 * 60;
const HARD_ZONE = 4;
const HARD_PERCENT = 90;
const HARD_RPE = 7;

function hasHardStep(steps: readonly Step[]): boolean {
  return steps.some((step) => {
    if (step.kind === "interval") {
      const target = step.target;
      if (target === undefined) return false;
      if ("zone" in target) return target.zone >= HARD_ZONE;
      if ("percent" in target) return target.percent >= HARD_PERCENT;
      return target.rpe >= HARD_RPE;
    }
    return step.kind === "repeat" || step.kind === "emom" || step.kind === "amrap" || step.kind === "circuit" ? hasHardStep(step.steps) : false;
  });
}

export function isHardOrLong(workout: Pick<PlannedWorkout, "script" | "durationSeconds">): boolean {
  const parsed = parseScript(workout.script);
  const seconds = workout.durationSeconds ?? (parsed.ok ? workoutDuration(parsed.value).seconds : 0);
  return seconds >= LONG_SESSION_SECONDS || (parsed.ok && hasHardStep(parsed.value.steps));
}

export type ReminderInput = Readonly<{
  settings: ReminderSettings;
  supplements: readonly Supplement[];
  intakes: readonly SupplementIntake[];
  meals: MealTimes;
  /** The check-in of today was done, or declared skipped. */
  checkinDone: boolean;
  /** Something was written today in the journal or in «how you feel»: the evening reminder has nothing to ask. */
  journalDone: boolean;
  /** The soreness question has a reason to be asked: a workout was done yesterday and today's soreness is not answered yet. */
  sorenessAsk: boolean;
  lastDone: LastDone;
  /** The planned sessions; only those of the day looked at count. */
  workouts: readonly PlannedWorkout[];
}>;

/**
 * What came due after `last` and up to `now`, still to do. It never looks back more than {@link OVERDUE_AFTER_MINUTES} minutes nor before
 * midnight: opening the app in the evening does not replay the whole day.
 */
export function dueReminders(input: ReminderInput, last: Moment, now: Moment): readonly DueReminder[] {
  const { settings } = input;
  const seen = last.day === now.day ? last.minutes : last.day > now.day ? now.minutes : -1;
  const from = now.minutes - OVERDUE_AFTER_MINUTES - 1 > seen ? now.minutes - OVERDUE_AFTER_MINUTES - 1 : seen;
  const due = (minutes: number): boolean => minutes > from && minutes <= now.minutes;
  const out: DueReminder[] = [];
  if (settings.supplements) {
    for (const group of groupByClock(dosesOn(now.day, input.supplements, input.intakes, input.meals, now))) {
      const names = group.doses.filter((d) => d.intake === null).map((d) => d.supplement.name);
      if (due(group.minutes) && names.length > 0) out.push(Object.freeze({ kind: "supplements", clock: group.clock, names: Object.freeze(names) }));
    }
  }
  const at = settings.checkin === null ? null : clockMinutes(settings.checkin);
  if (settings.checkin !== null && at !== null && due(at) && !input.checkinDone) out.push(Object.freeze({ kind: "checkin", clock: settings.checkin }));
  const journalAt = settings.journal === null ? null : clockMinutes(settings.journal);
  if (settings.journal !== null && journalAt !== null && due(journalAt) && !input.journalDone) out.push(Object.freeze({ kind: "journal", clock: settings.journal }));
  const sorenessAt = settings.soreness === null ? null : clockMinutes(settings.soreness);
  if (settings.soreness !== null && sorenessAt !== null && due(sorenessAt) && input.sorenessAsk) out.push(Object.freeze({ kind: "soreness", clock: settings.soreness }));
  for (const kind of CADENCE_KINDS) {
    const cadence = settings[kind];
    const minutes = cadence === null ? null : clockMinutes(cadence.clock);
    if (cadence !== null && minutes !== null && due(minutes) && now.day >= cadenceAnchor(cadence, input.lastDone[kind])) out.push(Object.freeze({ kind, clock: cadence.clock }));
  }
  const before = settings.preWorkout;
  if (before !== null) {
    for (const w of input.workouts) {
      const start = w.day === now.day && w.startTime !== undefined ? clockMinutes(w.startTime) : null;
      if (start === null || start - before.leadMinutes < 0 || (before.which === "hard-or-long" && !isHardOrLong(w))) continue;
      const at = start - before.leadMinutes;
      if (due(at)) out.push(Object.freeze({ kind: "preWorkout" as const, clock: `${String((at - (at % 60)) / 60).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`, title: w.title, startTime: w.startTime ?? "" }));
    }
  }
  return Object.freeze(out);
}

/** The same reminders as repeats: `days` are weekdays (0 = Monday), empty for every day; `since` is the first day it rings, always one of its own weekdays. */
export type RepeatingReminder = Readonly<{ kind: "supplements" | "checkin" | "journal" | "soreness" | CadenceKind; clock: string; days: readonly number[]; since: IsoDate; names: readonly string[]; /** Every this many days instead of by weekday (the cadences). */ everyDays?: number }>;

/** Supplements that share clock time, weekdays and first day make one repeat, so the calendar rings once. */
export function repeatingReminders(settings: ReminderSettings, supplements: readonly Supplement[], meals: MealTimes, today: IsoDate, lastDone: LastDone = NEVER_DONE): readonly RepeatingReminder[] {
  const groups = new Map<string, { clock: string; days: readonly number[]; since: IsoDate; names: string[] }>();
  if (settings.supplements) {
    for (const s of supplements) {
      if (!s.active) continue;
      let since = s.since !== undefined && s.since > today ? s.since : today;
      while (!isDueOn(s, since)) since = addDays(since, 1);
      for (const token of s.times) {
        const clock = resolveSupplementTime(token, meals);
        const key = `${clock}|${s.days.join(",")}|${since}`;
        const group = groups.get(key) ?? { clock, days: s.days, since, names: [] };
        if (!group.names.includes(s.name)) group.names.push(s.name);
        groups.set(key, group);
      }
    }
  }
  const out: RepeatingReminder[] = [...groups.values()].map((g) => Object.freeze({ kind: "supplements" as const, ...g, names: Object.freeze([...g.names].sort((a, b) => a.localeCompare(b))) }));
  // Daily ones: the calendar cannot know what was already done, so these ring every day like the check-in.
  if (settings.checkin !== null) out.push(Object.freeze({ kind: "checkin", clock: settings.checkin, days: [], since: today, names: [] }));
  if (settings.journal !== null) out.push(Object.freeze({ kind: "journal", clock: settings.journal, days: [], since: today, names: [] }));
  if (settings.soreness !== null) out.push(Object.freeze({ kind: "soreness", clock: settings.soreness, days: [], since: today, names: [] }));
  for (const kind of CADENCE_KINDS) {
    const cadence = settings[kind];
    if (cadence === null) continue;
    // The first ring is the day it is due, but never in the past; after that it repeats at the same interval (the calendar cannot know when it was done).
    const anchor = cadenceAnchor(cadence, lastDone[kind]);
    out.push(Object.freeze({ kind, clock: cadence.clock, days: [], since: anchor > today ? anchor : today, names: [], everyDays: cadence.everyDays }));
  }
  return Object.freeze(out.sort((a, b) => (a.clock < b.clock ? -1 : a.clock > b.clock ? 1 : a.days.join(",") !== b.days.join(",") ? (a.days.join(",") < b.days.join(",") ? -1 : 1) : a.since < b.since ? -1 : a.since > b.since ? 1 : 0)));
}
