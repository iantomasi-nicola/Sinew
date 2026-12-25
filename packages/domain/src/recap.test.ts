import { describe, expect, it } from "vitest";
import type { IsoDate } from "./calendar";
import { createJournalEntry, type JournalEntry } from "./journal";
import { feelingRecap, isMonth, journalRecap, monthOf, monthRange, shiftMonth, yearRecap, type Month } from "./recap";
import { createDailyWellness, type DailyWellness } from "./wellness";

const d = (s: string): IsoDate => s as IsoDate;
const m = (s: string): Month => s as Month;
const well = (day: string, mood?: number, stress?: number): DailyWellness => {
  const made = createDailyWellness({ id: `w-${day}`, day: d(day), ...(mood === undefined ? {} : { mood: { value: mood, source: "user" as const } }), ...(stress === undefined ? {} : { stress: { value: stress, source: "user" as const } }) });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const note = (id: string, day: string, tags: string[] = []): JournalEntry => {
  const made = createJournalEntry({ id, day: d(day), text: "x", tags });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};

describe("months", () => {
  it("knows real months, their first and last day (leap years included) and moves across years", () => {
    expect([isMonth("2026-12"), isMonth("2026-13"), isMonth("2026-1"), isMonth(5)]).toEqual([true, false, false, false]);
    expect(monthRange(m("2026-02"))).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(monthRange(m("2028-02")).to).toBe("2028-02-29");
    expect(monthRange(m("2026-12")).to).toBe("2026-12-31");
    expect([shiftMonth(m("2026-12"), 1), shiftMonth(m("2026-01"), -1), shiftMonth(m("2026-05"), 0), monthOf(d("2026-11-30"))]).toEqual(["2027-01", "2025-12", "2026-05", "2026-11"]);
  });
});

describe("feelingRecap", () => {
  // Mood on 5 of the 10 days of 1–10 Nov: 4, 2, 4, 5, 2 → sum 17, mean 3,4. Written by hand.
  const rows = [well("2026-11-01", 4), well("2026-11-02", 2), well("2026-11-04", 4), well("2026-11-07", 5), well("2026-11-09", 2), well("2026-10-31", 1), well("2026-11-11", 1)];
  const recap = feelingRecap(rows, "mood", d("2026-11-01"), d("2026-11-10"));
  it("counts recorded days against the range and averages only them; days outside the range do not count", () => {
    expect(recap).toMatchObject({ days: 10, recordedDays: 5 });
    expect(recap.mean).toBeCloseTo(3.4, 10);
    expect(recap.cells).toHaveLength(10);
    expect(recap.cells[2]).toEqual({ day: "2026-11-03", value: null });
  });
  it("gives the highest and the lowest value with every day that had it, never a verdict", () => {
    expect(recap.highest).toEqual({ value: 5, days: ["2026-11-07"] });
    expect(recap.lowest).toEqual({ value: 2, days: ["2026-11-02", "2026-11-09"] });
  });
  it("with nothing recorded there is no mean and no extremes (not 0)", () => {
    const empty = feelingRecap(rows, "energy", d("2026-11-01"), d("2026-11-10"));
    expect(empty).toMatchObject({ recordedDays: 0, mean: null, highest: null, lowest: null, days: 10 });
  });
  it("a single recorded day is both the highest and the lowest", () => {
    const one = feelingRecap([well("2026-11-03", 3)], "mood", d("2026-11-01"), d("2026-11-30"));
    expect([one.highest, one.lowest]).toEqual([{ value: 3, days: ["2026-11-03"] }, { value: 3, days: ["2026-11-03"] }]);
  });
});

describe("yearRecap", () => {
  const rows = [well("2026-01-15", 5), well("2026-01-20", 3), well("2026-11-02", 2), well("2025-12-31", 1)];
  it("gives twelve months, the months not started yet as null, the current month up to today, and the year total up to today", () => {
    const year = yearRecap(rows, "mood", 2026, d("2026-11-10"));
    expect(year.months).toHaveLength(12);
    expect(year.months[0]?.recap).toMatchObject({ recordedDays: 2, mean: 4, days: 31 });
    expect(year.months[1]?.recap).toMatchObject({ recordedDays: 0, mean: null, days: 28 });
    expect(year.months[10]?.recap).toMatchObject({ days: 10, recordedDays: 1, mean: 2 });
    expect(year.months[11]?.recap).toBeNull();
    expect(year.total).toMatchObject({ recordedDays: 3, days: 314 });
    expect(year.total.mean).toBeCloseTo(10 / 3, 10);
  });
  it("a past year is complete and a day of another year is not mixed in", () => {
    const past = yearRecap(rows, "mood", 2025, d("2026-11-10"));
    expect(past.total).toMatchObject({ days: 365, recordedDays: 1, mean: 1 });
    expect(past.months.every((x) => x.recap !== null)).toBe(true);
  });
});

describe("journalRecap", () => {
  it("counts notes and the days written, and gives the most used labels, most used first then alphabetical", () => {
    const all = [note("1", "2026-11-01", ["corsa", "sonno"]), note("2", "2026-11-01", ["corsa"]), note("3", "2026-11-05", ["gara", "sonno"]), note("4", "2026-10-30", ["corsa"])];
    expect(journalRecap(all, d("2026-11-01"), d("2026-11-30"))).toEqual({ from: "2026-11-01", to: "2026-11-30", days: 30, notes: 3, daysWritten: 2, tags: [{ tag: "corsa", count: 2 }, { tag: "sonno", count: 2 }, { tag: "gara", count: 1 }] });
    expect(journalRecap(all, d("2026-11-01"), d("2026-11-30"), 1).tags).toEqual([{ tag: "corsa", count: 2 }]);
    expect(journalRecap([], d("2026-11-01"), d("2026-11-30"))).toMatchObject({ notes: 0, daysWritten: 0, tags: [] });
  });
});
