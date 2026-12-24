import { describe, expect, it } from "vitest";
import type { IsoDate } from "./calendar";
import { createJournalEntry, journalCoverage, normalizeTag, searchJournal, tagCounts, type JournalEntry } from "./journal";
import { createSorenessDay, sorenessHistory, sorenessSummary, soreGroups } from "./soreness";
import { createDailyWellness, isWellnessValue, type DailyWellness } from "./wellness";
import { comparePeriods, periodMean } from "./wellness-trend";

const d = (s: string): IsoDate => s as IsoDate;
const entry = (id: string, day: string, text: string, tags: string[] = [], time?: string): JournalEntry => {
  const made = createJournalEntry({ id, day: d(day), text, tags, ...(time === undefined ? {} : { time }) });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const well = (day: string, input: Partial<Record<"mood" | "energy" | "sleepQuality", number>>): DailyWellness => {
  const made = createDailyWellness({
    id: `w-${day}`,
    day: d(day),
    ...(input.mood === undefined ? {} : { mood: { value: input.mood, source: "user" as const } }),
    ...(input.energy === undefined ? {} : { energy: { value: input.energy, source: "user" as const } }),
    ...(input.sleepQuality === undefined ? {} : { sleepQuality: { value: input.sleepQuality, source: "user" as const } }),
  });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};

describe("journal entry", () => {
  it("normalizes tags and refuses a bad one, empty text, a wrong time", () => {
    expect(normalizeTag(" #Gara-10K ")).toBe("gara-10k");
    expect(normalizeTag("two words")).toBeNull();
    expect(normalizeTag("#")).toBeNull();
    expect(entry("a", "2026-12-01", "  Corsa lenta  ", ["Gara", "#gara", "sonno"]).tags).toEqual(["gara", "sonno"]);
    expect(createJournalEntry({ id: "a", day: d("2026-12-01"), text: "   " })).toEqual({ ok: false, error: "invalid-text" });
    expect(createJournalEntry({ id: "a", day: d("2026-12-01"), text: "x", tags: ["a b"] })).toEqual({ ok: false, error: "invalid-tags" });
    expect(createJournalEntry({ id: "a", day: d("2026-12-01"), text: "x", time: "25:00" })).toEqual({ ok: false, error: "invalid-time" });
    expect(createJournalEntry({ id: "a", day: d("2026-02-30"), text: "x" })).toEqual({ ok: false, error: "invalid-day" });
    expect(createJournalEntry({ id: "a", day: d("2026-12-01"), text: "x".repeat(2001) })).toEqual({ ok: false, error: "invalid-text" });
  });
  it("searches text and tags ignoring case and accents, every word must match, newest first", () => {
    const all = [entry("1", "2026-12-01", "Gamba pesante dopo le ripetute", ["corsa"]), entry("2", "2026-12-03", "Più energia, ho dormito bene", ["sonno"], "07:30"), entry("3", "2026-12-03", "Piu stanco", ["sonno", "corsa"], "21:00")];
    expect(searchJournal(all, { query: "piu" }).map((e) => e.id)).toEqual(["3", "2"]);
    expect(searchJournal(all, { query: "gamba ripetute" }).map((e) => e.id)).toEqual(["1"]);
    expect(searchJournal(all, { query: "gamba dormito" })).toEqual([]);
    expect(searchJournal(all, { tag: "#Corsa" }).map((e) => e.id)).toEqual(["3", "1"]);
    expect(searchJournal(all, { query: "SONNO" }).map((e) => e.id)).toEqual(["3", "2"]);
    expect(searchJournal(all, { from: d("2026-12-02") }).map((e) => e.id)).toEqual(["3", "2"]);
    expect(searchJournal(all, { tag: "due parole" })).toEqual([]);
  });
  it("counts tags and the days written", () => {
    const all = [entry("1", "2026-12-01", "a", ["x"]), entry("2", "2026-12-01", "b", ["x", "y"]), entry("3", "2026-12-05", "c", ["y"])];
    expect(tagCounts(all)).toEqual([{ tag: "x", count: 2 }, { tag: "y", count: 2 }]);
    expect(journalCoverage(all, d("2026-12-07"), 7)).toEqual({ written: 2, days: 7 });
    expect(journalCoverage(all, d("2026-12-07"), 3)).toEqual({ written: 1, days: 3 });
  });
});

describe("soreness day", () => {
  it("accepts only known groups and levels 1..3; an empty day is a recorded «none»", () => {
    expect(createSorenessDay({ id: "s", day: d("2026-12-01"), groups: { quadriceps: 2, core: 1 } }).ok).toBe(true);
    expect(createSorenessDay({ id: "s", day: d("2026-12-01"), groups: { knees: 1 } })).toEqual({ ok: false, error: "invalid-group" });
    expect(createSorenessDay({ id: "s", day: d("2026-12-01"), groups: { core: 0 } })).toEqual({ ok: false, error: "invalid-level" });
    expect(createSorenessDay({ id: "s", day: d("2026-12-01"), groups: { core: 4 } })).toEqual({ ok: false, error: "invalid-level" });
    const none = createSorenessDay({ id: "s", day: d("2026-12-01") });
    expect(none.ok && soreGroups(none.value)).toEqual([]);
  });
  it("keeps «not recorded» apart from «not sore» in the history", () => {
    const a = createSorenessDay({ id: "a", day: d("2026-12-01"), groups: { glutes: 3 } });
    const b = createSorenessDay({ id: "b", day: d("2026-12-03") });
    if (!a.ok || !b.ok) throw new Error("fixture");
    expect(sorenessHistory([a.value, b.value], "glutes", d("2026-12-01"), d("2026-12-03"))).toEqual([
      { day: "2026-12-01", recorded: true, level: 3 },
      { day: "2026-12-02", recorded: false, level: null },
      { day: "2026-12-03", recorded: true, level: null },
    ]);
    const sum = sorenessSummary([a.value, b.value], d("2026-12-07"), 7);
    expect(sum.recordedDays).toBe(2);
    expect(sum.soreDays.glutes).toBe(1);
    expect(sum.soreDays.chest).toBe(0);
  });
});

describe("perceived sleep and period figures", () => {
  it("sleepQuality is a user-only 1..5 feeling", () => {
    expect(isWellnessValue("sleepQuality", 5)).toBe(true);
    expect(isWellnessValue("sleepQuality", 0)).toBe(false);
    expect(isWellnessValue("sleepQuality", 2.5)).toBe(false);
    expect(createDailyWellness({ id: "w", day: d("2026-12-01"), sleepQuality: { value: 3, source: "intervals" } })).toEqual({ ok: false, error: "user-only-field" });
  });
  it("means skip days without data and report how many days had it; no difference without both periods", () => {
    const rows = [well("2026-12-07", { mood: 4 }), well("2026-12-05", { mood: 2 }), well("2026-12-01", { mood: 5 })];
    expect(periodMean(rows, "mood", d("2026-12-07"), 7)).toEqual({ mean: 11 / 3, recordedDays: 3, days: 7 });
    expect(periodMean(rows, "energy", d("2026-12-07"), 7)).toEqual({ mean: null, recordedDays: 0, days: 7 });
    const cmp = comparePeriods(rows, "mood", d("2026-12-07"), 3);
    expect(cmp.current.mean).toBe(3);
    expect(cmp.previous.mean).toBeNull();
    expect(cmp.difference).toBeNull();
    const both = comparePeriods([...rows, well("2026-12-03", { mood: 5 })], "mood", d("2026-12-07"), 3);
    expect(both.difference).toBe(3 - 5);
  });
});
