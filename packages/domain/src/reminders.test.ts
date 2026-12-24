import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import { dueReminders, isReminderOn, NO_REMINDERS, repeatingReminders, type ReminderInput } from "./reminders";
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
const input = (extra: Partial<ReminderInput> = {}): ReminderInput => ({ settings: { ...NO_REMINDERS, supplements: true, checkin: "07:00" }, supplements: [VITD, CREATINE], intakes: [], meals: DEFAULT_MEAL_TIMES, checkinDone: false, journalDone: false, sorenessAsk: false, ...extra });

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
