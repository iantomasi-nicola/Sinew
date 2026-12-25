import { describe, expect, it } from "vitest";
import type { IsoDate } from "./calendar";
import { createSorenessDay, sorenessHistory, sorenessSummary, hasGroupAnswer, type SorenessDay } from "./soreness";
import { planDomsMove, planDomsRestore } from "./soreness-migration";
import { createDailyWellness, type DailyWellness } from "./wellness";

const d = (s: string): IsoDate => s as IsoDate;
const well = (day: string, doms?: number, mood?: number): DailyWellness => {
  const made = createDailyWellness({
    id: `w-${day}`,
    day: d(day),
    ...(doms === undefined ? {} : { doms: { value: doms, source: "user" as const } }),
    ...(mood === undefined ? {} : { mood: { value: mood, source: "user" as const } }),
  });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const sore = (day: string, extra: { groups?: Record<string, number>; overall?: number; groupsKnown?: boolean } = {}): SorenessDay => {
  const made = createSorenessDay({ id: `s-${day}`, day: d(day), ...extra });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};

describe("soreness day with an old overall reading", () => {
  it("accepts an overall 0..10 (integer) and refuses the rest; an overall-only day has no groups", () => {
    expect(createSorenessDay({ id: "s", day: d("2026-12-01"), groups: { core: 1 }, overall: 4 }).ok).toBe(true);
    expect(createSorenessDay({ id: "s", day: d("2026-12-01"), groupsKnown: false, overall: 0 }).ok).toBe(true);
    for (const overall of [11, -1, 2.5]) expect(createSorenessDay({ id: "s", day: d("2026-12-01"), overall })).toEqual({ ok: false, error: "invalid-overall" });
    // Groups cannot be both unknown and listed; unknown with nothing at all says nothing.
    expect(createSorenessDay({ id: "s", day: d("2026-12-01"), groups: { core: 1 }, groupsKnown: false, overall: 3 })).toEqual({ ok: false, error: "invalid-group" });
    expect(createSorenessDay({ id: "s", day: d("2026-12-01"), groupsKnown: false })).toEqual({ ok: false, error: "invalid-overall" });
  });
  it("is not an answer by group: the history shows it as not recorded and the summary does not count it", () => {
    const only = sore("2026-12-01", { groupsKnown: false, overall: 6 });
    expect(hasGroupAnswer(only)).toBe(false);
    expect(sorenessHistory([only], "core", d("2026-12-01"), d("2026-12-01"))).toEqual([{ day: "2026-12-01", recorded: false, level: null }]);
    const mixed = sore("2026-12-02", { groups: { core: 2 }, overall: 6 });
    expect(sorenessSummary([only, mixed], d("2026-12-07"), 7)).toMatchObject({ recordedDays: 1 });
    expect(sorenessSummary([only, mixed], d("2026-12-07"), 7).soreDays.core).toBe(1);
  });
});

describe("planDomsMove", () => {
  it("moves every day with an old reading, in day order, keeping the value exactly (0 is a value)", () => {
    const plan = planDomsMove([well("2026-12-03", 0), well("2026-12-01", 7), well("2026-12-02", undefined, 4)], []);
    expect(plan.conflicts).toEqual([]);
    expect(plan.moves).toEqual([
      { day: "2026-12-01", value: 7, wellnessId: "w-2026-12-01", sorenessId: null, writeOverall: true },
      { day: "2026-12-03", value: 0, wellnessId: "w-2026-12-03", sorenessId: null, writeOverall: true },
    ]);
  });
  it("reuses the soreness record of the day when the person already answered by group", () => {
    const plan = planDomsMove([well("2026-12-01", 5)], [sore("2026-12-01", { groups: { calves: 2 } })]);
    expect(plan.moves).toEqual([{ day: "2026-12-01", value: 5, wellnessId: "w-2026-12-01", sorenessId: "s-2026-12-01", writeOverall: true }]);
  });
  it("finishes an interrupted run (same value on both sides) and reports a different value as a conflict, touching neither", () => {
    const plan = planDomsMove([well("2026-12-01", 5), well("2026-12-02", 3)], [sore("2026-12-01", { groupsKnown: false, overall: 5 }), sore("2026-12-02", { groupsKnown: false, overall: 9 })]);
    expect(plan.moves).toEqual([{ day: "2026-12-01", value: 5, wellnessId: "w-2026-12-01", sorenessId: "s-2026-12-01", writeOverall: false }]);
    expect(plan.conflicts).toEqual(["2026-12-02"]);
  });
  it("has nothing to do on a fresh account", () => {
    expect(planDomsMove([well("2026-12-01", undefined, 3)], [])).toEqual({ moves: [], conflicts: [] });
  });
});

describe("planDomsRestore", () => {
  it("puts every overall reading back; an overall-only day goes away entirely, one with groups only loses the overall", () => {
    const plan = planDomsRestore([well("2026-12-02", undefined, 4)], [sore("2026-12-01", { groupsKnown: false, overall: 7 }), sore("2026-12-02", { groups: { core: 1 }, overall: 2 }), sore("2026-12-03", { groups: { core: 1 } })]);
    expect(plan.moves).toEqual([
      { day: "2026-12-01", value: 7, sorenessId: "s-2026-12-01", wellnessId: null, writeDoms: true, removeRecord: true },
      { day: "2026-12-02", value: 2, sorenessId: "s-2026-12-02", wellnessId: "w-2026-12-02", writeDoms: true, removeRecord: false },
    ]);
  });
  it("a different value in the Check-in is a conflict; the same value only cleans the soreness side", () => {
    const plan = planDomsRestore([well("2026-12-01", 3), well("2026-12-02", 6)], [sore("2026-12-01", { groupsKnown: false, overall: 9 }), sore("2026-12-02", { groupsKnown: false, overall: 6 })]);
    expect(plan.conflicts).toEqual(["2026-12-01"]);
    expect(plan.moves).toEqual([{ day: "2026-12-02", value: 6, sorenessId: "s-2026-12-02", wellnessId: "w-2026-12-02", writeDoms: false, removeRecord: true }]);
  });
});
