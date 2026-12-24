import { addDays, type IsoDate } from "./calendar";
import type { Supplement, SupplementIntake } from "./supplement";
import { clockMinutes, dosesOn, groupByClock, isDueOn, OVERDUE_AFTER_MINUTES, resolveSupplementTime, type MealTimes, type Moment } from "./supplement-schedule";

/**
 * Reminders the person turned on: what is due now, and the same thing as weekly repeats for a calendar. Pure functions: whoever calls
 * them brings the moment of the last look and of this one, and shows (or writes to a file) what comes back.
 */

export type ReminderSettings = Readonly<{
  /** One reminder per clock time for all the supplements due at it. */
  supplements: boolean;
  /** `HH:MM` of the daily check-in reminder, `null` when it is off. */
  checkin: string | null;
  /** `HH:MM` of the end-of-day reminder for the journal and «how you feel», `null` when it is off. */
  journal: string | null;
  /** `HH:MM` of the morning «muscle soreness?» reminder, `null` when it is off. */
  soreness: string | null;
}>;

export const NO_REMINDERS: ReminderSettings = Object.freeze({ supplements: false, checkin: null, journal: null, soreness: null });

export const isReminderOn = (s: ReminderSettings): boolean => s.supplements || s.checkin !== null || s.journal !== null || s.soreness !== null;

export type DueReminder = Readonly<{ kind: "supplements"; clock: string; names: readonly string[] } | { kind: "checkin" | "journal" | "soreness"; clock: string }>;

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
  return Object.freeze(out);
}

/** The same reminders as repeats: `days` are weekdays (0 = Monday), empty for every day; `since` is the first day it rings, always one of its own weekdays. */
export type RepeatingReminder = Readonly<{ kind: "supplements" | "checkin" | "journal" | "soreness"; clock: string; days: readonly number[]; since: IsoDate; names: readonly string[] }>;

/** Supplements that share clock time, weekdays and first day make one repeat, so the calendar rings once. */
export function repeatingReminders(settings: ReminderSettings, supplements: readonly Supplement[], meals: MealTimes, today: IsoDate): readonly RepeatingReminder[] {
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
  return Object.freeze(out.sort((a, b) => (a.clock < b.clock ? -1 : a.clock > b.clock ? 1 : a.days.join(",") !== b.days.join(",") ? (a.days.join(",") < b.days.join(",") ? -1 : 1) : a.since < b.since ? -1 : a.since > b.since ? 1 : 0)));
}
