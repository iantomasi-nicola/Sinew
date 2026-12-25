import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import { cadenceAnchor, dueReminders, isHardOrLong, isReminderOn, NEVER_DONE, NO_REMINDERS, repeatingReminders, type ReminderInput, type ReminderSettings } from "./reminders";
import type { PlannedWorkout } from "./trainingplan";
import { createSupplement, createSupplementIntake, type Supplement } from "./supplement";
import { DEFAULT_MEAL_TIMES } from "./supplement-schedule";

const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const MON = day("2026-11-02");
const SUN = day("2026-11-01");
const sup = (id: string, name: string, times: string[], extra: Partial<{ days: number[]; since: IsoDate; active: boolean }> = {}): Supplement => {
  const made = createSupplement({ id, name, times, days: extra.days ?? [], withFood: false, active: extra.active ?? true, ...(extra.since === undefined ? {} : { since: extra.since }) });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
// Breakfast is 07:30 by default, so «~b» and «07:30» ring together.
const CREATINE = sup("a", "Creatina", ["07:30", "20:00"]);
const VITD = sup("b", "Vitamina D", ["~b"]);
const at = (minutes: number, on = MON) => ({ day: on, minutes });
const input = (extra: Partial<ReminderInput> = {}): ReminderInput => ({ settings: { ...NO_REMINDERS, supplements: true, checkin: "07:00" }, supplements: [VITD, CREATINE], intakes: [], meals: DEFAULT_MEAL_TIMES, checkinDone: false, journalDone: false, sorenessAsk: false, lastDone: NEVER_DONE, workouts: [], ...extra });

describe("dueReminders", () => {
  it("one reminder for everything due at the same time, once", () => {
    // 07:30 = minute 450.
    expect(dueReminders(input(), at(449), at(450))).toEqual([{ kind: "supplements", clock: "07:30", names: ["Creatina", "Vitamina D"] }]);
    expect(dueReminders(input(), at(450), at(451))).toEqual([]);
  });
  it("what was already taken is not asked again; with all taken there is no reminder", () => {
    const tick = (supplementId: string, slot: string) => {
      const made = createSupplementIntake({ id: `${supplementId}-${slot}`, supplementId, slot, day: MON, takenAt: "07:10" });
      if (!made.ok) throw new Error(made.error);
      return made.value;
    };
    expect(dueReminders(input({ intakes: [tick("a", "07:30")] }), at(449), at(450))).toEqual([{ kind: "supplements", clock: "07:30", names: ["Vitamina D"] }]);
    expect(dueReminders(input({ intakes: [tick("a", "07:30"), tick("b", "~b")] }), at(449), at(450))).toEqual([]);
  });
  it("looks back an hour at most, never into yesterday", () => {
    expect(dueReminders(input(), at(0), at(480)).map((r) => r.kind)).toEqual(["supplements", "checkin"]); // 08:00: 07:00 is exactly 60 minutes ago
    expect(dueReminders(input(), at(0), at(511))).toEqual([]); // 08:31
    expect(dueReminders(input(), at(1439, SUN), at(450))).toHaveLength(2);
    // The clock went back a day: nothing is repeated.
    expect(dueReminders(input(), at(10, MON), at(450, SUN))).toEqual([]);
  });
  it("the check-in one stops once it is done, and nothing is due when all is off", () => {
    expect(dueReminders(input({ checkinDone: true }), at(419), at(420))).toEqual([]);
    expect(dueReminders(input({ settings: NO_REMINDERS }), at(0), at(450))).toEqual([]);
    expect([isReminderOn(NO_REMINDERS), isReminderOn({ ...NO_REMINDERS, checkin: "07:00" })]).toEqual([false, true]);
    expect([isReminderOn({ ...NO_REMINDERS, journal: "21:00" }), isReminderOn({ ...NO_REMINDERS, soreness: "08:30" })]).toEqual([true, true]);
  });
});

describe("end-of-day journal and morning soreness reminders", () => {
  const only = (extra: Partial<ReminderInput>): ReminderInput => input({ settings: NO_REMINDERS, ...extra });
  it("both are off by default: nothing rings and the settings count as off", () => {
    expect(NO_REMINDERS.journal).toBeNull();
    expect(NO_REMINDERS.soreness).toBeNull();
    expect(dueReminders(only({ journalDone: false, sorenessAsk: true }), at(0), at(1300))).toEqual([]);
  });
  it("the journal one rings at its time and not when something was already written today", () => {
    const on = { settings: { ...NO_REMINDERS, journal: "21:00" } };
    // 21:00 = minute 1260.
    expect(dueReminders(only(on), at(1259), at(1260))).toEqual([{ kind: "journal", clock: "21:00" }]);
    expect(dueReminders(only({ ...on, journalDone: true }), at(1259), at(1260))).toEqual([]);
    expect(dueReminders(only(on), at(1260), at(1261))).toEqual([]);
  });
  it("the soreness one rings only when there is a reason to ask (a workout yesterday, not answered yet)", () => {
    const on = { settings: { ...NO_REMINDERS, soreness: "08:30" } };
    // 08:30 = minute 510.
    expect(dueReminders(only({ ...on, sorenessAsk: true }), at(509), at(510))).toEqual([{ kind: "soreness", clock: "08:30" }]);
    expect(dueReminders(only({ ...on, sorenessAsk: false }), at(509), at(510))).toEqual([]);
  });
  it("in the calendar file both are daily repeats at their time", () => {
    const list = repeatingReminders({ ...NO_REMINDERS, journal: "21:00", soreness: "08:30" }, [], DEFAULT_MEAL_TIMES, MON);
    expect(list).toEqual([
      { kind: "soreness", clock: "08:30", days: [], since: MON, names: [] },
      { kind: "journal", clock: "21:00", days: [], since: MON, names: [] },
    ]);
  });
});

describe("repeatingReminders", () => {
  it("groups by time, weekdays and first day (a Tuesday-Wednesday one starts on Tuesday); a paused one is out; a future start is kept", () => {
    const later = day("2026-11-10");
    const list = repeatingReminders({ ...NO_REMINDERS, supplements: true, checkin: "07:00" }, [CREATINE, VITD, sup("c", "Magnesio", ["20:00"], { days: [1, 2] }), sup("d", "Ferro", ["20:00"], { since: later }), sup("e", "Omega 3", ["20:00"], { active: false })], DEFAULT_MEAL_TIMES, MON);
    expect(list).toEqual([
      { kind: "checkin", clock: "07:00", days: [], since: MON, names: [] },
      { kind: "supplements", clock: "07:30", days: [], since: MON, names: ["Creatina", "Vitamina D"] },
      { kind: "supplements", clock: "20:00", days: [], since: MON, names: ["Creatina"] },
      { kind: "supplements", clock: "20:00", days: [], since: later, names: ["Ferro"] },
      { kind: "supplements", clock: "20:00", days: [1, 2], since: day("2026-11-03"), names: ["Magnesio"] },
    ]);
    expect(repeatingReminders(NO_REMINDERS, [CREATINE], DEFAULT_MEAL_TIMES, MON)).toEqual([]);
  });
});

/*
  Worked by hand. Monday 2/11/2026 (MON). A cadence rings from its anchor day: `since`, or the last time + the interval if later.
    measures every 14 days since 1/11: never done -> anchor 1/11 (due today); done 25/10 -> 25/10 + 14 = 8/11 (not due today, due on the 8th)
    done 2/11 (today) -> anchor 16/11
*/
const settingsWith = (extra: Partial<ReminderSettings>): ReminderSettings => ({ ...NO_REMINDERS, ...extra });
const cadence = (everyDays: number, clock: string, since: IsoDate) => ({ everyDays, clock, since });
const workout = (extra: Partial<PlannedWorkout>): PlannedWorkout => ({ id: "w", day: MON, title: "Corsa", sport: "run", script: "", source: "local", sync: "local-only", ...extra });

describe("cadence reminders (measures, photos, running test)", () => {
  it("the anchor is the later of the start and the last time plus the interval", () => {
    const c = cadence(14, "08:00", day("2026-11-01"));
    expect(cadenceAnchor(c, null)).toBe("2026-11-01");
    expect(cadenceAnchor(c, day("2026-10-25"))).toBe("2026-11-08");
    expect(cadenceAnchor(c, day("2026-11-02"))).toBe("2026-11-16");
    // Old data before the reminder was turned on does not make it ring in the past.
    expect(cadenceAnchor(c, day("2026-09-01"))).toBe("2026-11-01");
  });
  it("rings at its time on the day it is due, and not before that day", () => {
    const s = settingsWith({ measures: cadence(14, "08:00", day("2026-11-01")) });
    expect(dueReminders(input({ settings: s }), at(479), at(480))).toEqual([{ kind: "measures", clock: "08:00" }]);
    expect(dueReminders(input({ settings: s, lastDone: { ...NEVER_DONE, measures: day("2026-10-25") } }), at(479), at(480))).toEqual([]);
    expect(dueReminders(input({ settings: s, lastDone: { ...NEVER_DONE, measures: day("2026-10-19") } }), at(479), at(480))).toEqual([{ kind: "measures", clock: "08:00" }]);
    expect(dueReminders(input({ settings: s, lastDone: { ...NEVER_DONE, measures: MON } }), at(479), at(480))).toEqual([]);
  });
  it("health measures ring on their own interval, not on the body measures", () => {
    const s = settingsWith({ health: cadence(7, "08:00", day("2026-10-01")) });
    expect(dueReminders(input({ settings: s, lastDone: { ...NEVER_DONE, measures: MON, health: day("2026-10-26") } }), at(479), at(480))).toEqual([{ kind: "health", clock: "08:00" }]);
    expect(dueReminders(input({ settings: s, lastDone: { ...NEVER_DONE, health: day("2026-10-27") } }), at(479), at(480))).toEqual([]);
  });
  it("the kinds are independent", () => {
    const s = settingsWith({ measures: cadence(7, "08:00", MON), photos: cadence(30, "08:00", MON), runTest: cadence(56, "08:00", MON) });
    expect(dueReminders(input({ settings: s, lastDone: { ...NEVER_DONE, photos: day("2026-10-20") } }), at(479), at(480)).map((r) => r.kind)).toEqual(["measures", "runTest"]);
  });
  it("is part of the calendar file as an every-N-days repeat starting on the first day it is due, never in the past", () => {
    const s = settingsWith({ photos: cadence(30, "09:00", day("2026-10-01")), runTest: cadence(56, "07:00", MON) });
    expect(repeatingReminders(s, [], DEFAULT_MEAL_TIMES, MON, { ...NEVER_DONE, photos: day("2026-10-20"), runTest: MON })).toEqual([
      { kind: "runTest", clock: "07:00", days: [], since: day("2026-12-28"), names: [], everyDays: 56 },
      { kind: "photos", clock: "09:00", days: [], since: day("2026-11-19"), names: [], everyDays: 30 },
    ]);
  });
});

describe("before a session", () => {
  const pre = (which: "all" | "hard-or-long", leadMinutes: 60 | 90 | 120 | 180 = 120) => settingsWith({ preWorkout: { leadMinutes, which } });
  it("rings the chosen time before a session with a start time: 18:00 minus 2 h = 16:00 (minute 960)", () => {
    const ws = [workout({ startTime: "18:00" })];
    expect(dueReminders(input({ settings: pre("all"), workouts: ws }), at(959), at(960))).toEqual([{ kind: "preWorkout", clock: "16:00", title: "Corsa", startTime: "18:00" }]);
    expect(dueReminders(input({ settings: pre("all", 90), workouts: ws }), at(989), at(990))).toHaveLength(1);
    expect(dueReminders(input({ settings: pre("all"), workouts: ws }), at(960), at(961))).toEqual([]);
  });
  it("is silent for a session without a start time, on another day, or whose reminder would fall before midnight", () => {
    expect(dueReminders(input({ settings: pre("all"), workouts: [workout({})] }), at(0), at(1000))).toEqual([]);
    expect(dueReminders(input({ settings: pre("all"), workouts: [workout({ startTime: "18:00", day: day("2026-11-03") })] }), at(959), at(960))).toEqual([]);
    expect(dueReminders(input({ settings: pre("all", 180), workouts: [workout({ startTime: "02:00" })] }), at(0), at(60))).toEqual([]);
  });
  it("«hard or long» keeps a session of 90 minutes or more, an interval in zone 4+, at 90 %+ or at RPE 7+, and drops an easy short one", () => {
    expect(isHardOrLong({ script: "", durationSeconds: 5400 })).toBe(true);
    expect(isHardOrLong({ script: "", durationSeconds: 5399 })).toBe(false);
    expect(isHardOrLong({ script: "10m Z2 / 5m Z4", durationSeconds: 1800 })).toBe(true);
    expect(isHardOrLong({ script: "10m Z2 / 20m Z3", durationSeconds: 1800 })).toBe(false);
    expect(isHardOrLong({ script: "3m 95% pace" })).toBe(true);
    expect(isHardOrLong({ script: "30m rpe 3" })).toBe(false);
    const ws = [workout({ startTime: "18:00", script: "30m Z2", durationSeconds: 1800 }), workout({ id: "x", title: "Soglia", startTime: "18:00", script: "10m Z4", durationSeconds: 1800 })];
    expect(dueReminders(input({ settings: pre("hard-or-long"), workouts: ws }), at(959), at(960)).map((r) => r.kind === "preWorkout" && r.title)).toEqual(["Soglia"]);
  });
});
