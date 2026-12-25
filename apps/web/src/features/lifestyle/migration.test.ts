import { dailyWellnessFromData, sorenessDayFromData } from "@sinew/data";
import { describe, expect, it } from "vitest";
import { put, uuid } from "../../test-support/kitchen";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";
import { saveSoreness, setOverallSoreness } from "./actions";
import { moveDoms, restoreDoms } from "./migration";

/*
  Synthetic fixture, expected values written by hand (SNW-2806). Days:
  11-01 old overall only (6) · 11-02 old overall 0 with a mood and a heart rate · 11-03 overall 4 and soreness by group already answered ·
  11-04 only a mood (nothing to move) · 11-05 overall 8 here but a DIFFERENT overall 2 already on the soreness side (conflict, untouched).
*/
const user = (value: number) => ({ value, source: "user", provenance: "user" });
async function fixture(): Promise<TestRuntime> {
  const test = await createTestRuntime();
  await put(test, "daily_wellness", uuid(601), { id: uuid(601), day: "2026-11-01", doms: user(6) });
  await put(test, "daily_wellness", uuid(602), { id: uuid(602), day: "2026-11-02", doms: user(0), mood: user(4), restingHeartRate: user(52) });
  await put(test, "daily_wellness", uuid(603), { id: uuid(603), day: "2026-11-03", doms: user(4), note: "gambe" });
  await put(test, "daily_wellness", uuid(604), { id: uuid(604), day: "2026-11-04", mood: user(3) });
  await put(test, "daily_wellness", uuid(605), { id: uuid(605), day: "2026-11-05", doms: user(8) });
  await put(test, "soreness_days", uuid(611), { id: uuid(611), day: "2026-11-03", groups: { calves: 2 } });
  await put(test, "soreness_days", uuid(615), { id: uuid(615), day: "2026-11-05", groups: {}, groupsKnown: false, overall: 2 });
  return test;
}

/** What the person can see, by day and without record ids: the readings of each wellness day and each soreness day. */
async function snapshot(test: TestRuntime) {
  const rows = async (collection: string) => (await test.runtime.data.store.list(collection)).map((r) => r.data);
  const wellness = (await rows("daily_wellness")).map((d) => {
    const w = dailyWellnessFromData(d);
    if (!w.ok) throw new Error(w.error);
    return Object.fromEntries(Object.entries(w.value).filter(([k]) => k !== "id")) as Omit<typeof w.value, "id">;
  });
  const soreness = (await rows("soreness_days")).map((d) => {
    const s = sorenessDayFromData(d);
    if (!s.ok) throw new Error(s.error);
    return Object.fromEntries(Object.entries(s.value).filter(([k]) => k !== "id")) as Omit<typeof s.value, "id">;
  });
  const byDay = (a: { day: string }, b: { day: string }) => a.day.localeCompare(b.day);
  return { wellness: wellness.sort(byDay), soreness: soreness.sort(byDay) };
}

describe("moving the old overall soreness out of the Check-in", () => {
  it("keeps every value exactly, leaves the other readings alone, and marks the day as «groups not described»", async () => {
    const test = await fixture();
    const report = await moveDoms(test.runtime.data.ctx);
    expect(report).toEqual({ ok: true, value: { moved: 3, conflicts: 1 } });
    const after = await snapshot(test);
    // Nothing of the check-in is lost: 11-01 had only the overall reading, so its record is gone; the others keep everything but `doms`.
    expect(after.wellness.map((w) => [w.day, w.doms, w.mood?.value, w.restingHeartRate?.value, w.note])).toEqual([
      ["2026-11-02", undefined, 4, 52, undefined],
      ["2026-11-03", undefined, undefined, undefined, "gambe"],
      ["2026-11-04", undefined, 3, undefined, undefined],
      ["2026-11-05", { value: 8, source: "user", provenance: "user" }, undefined, undefined, undefined],
    ]);
    expect(after.soreness.map((s) => [s.day, s.overall, s.groupsKnown, s.groups])).toEqual([
      ["2026-11-01", 6, false, {}],
      ["2026-11-02", 0, false, {}],
      ["2026-11-03", 4, true, { calves: 2 }],
      ["2026-11-05", 2, false, {}],
    ]);
  });
  it("is idempotent, and finishes a run that stopped between the two writes of a day", async () => {
    const test = await fixture();
    // The copy of 11-01 was written, the source not yet cleaned: both places hold 6.
    await setOverallSoreness(test.runtime.data.ctx, "2026-11-01" as never, 6);
    expect(await moveDoms(test.runtime.data.ctx)).toEqual({ ok: true, value: { moved: 3, conflicts: 1 } });
    const once = await snapshot(test);
    expect(await moveDoms(test.runtime.data.ctx)).toEqual({ ok: true, value: { moved: 0, conflicts: 1 } });
    expect(await snapshot(test)).toEqual(once);
    expect(once.soreness.filter((s) => s.day === "2026-11-01")).toHaveLength(1);
  });
  it("the way back restores the Check-in exactly as it was, for every day that was moved", async () => {
    const test = await fixture();
    const before = await snapshot(test);
    await moveDoms(test.runtime.data.ctx);
    expect(await restoreDoms(test.runtime.data.ctx)).toEqual({ ok: true, value: { moved: 3, conflicts: 1 } });
    const after = await snapshot(test);
    // The conflict day: its two different values are both still there and are only reported (restoring would need to choose one).
    expect(after.wellness).toEqual(before.wellness);
    expect(after.soreness).toEqual(before.soreness);
  });
  it("answering by group on a day that holds only the overall keeps it, and taking the answer back returns to overall-only", async () => {
    const test = await fixture();
    await moveDoms(test.runtime.data.ctx);
    const ctx = test.runtime.data.ctx;
    await saveSoreness(ctx, "2026-11-01" as never, { quadriceps: 2 });
    expect((await snapshot(test)).soreness[0]).toMatchObject({ day: "2026-11-01", overall: 6, groupsKnown: true, groups: { quadriceps: 2 } });
    await saveSoreness(ctx, "2026-11-01" as never, null);
    expect((await snapshot(test)).soreness[0]).toMatchObject({ day: "2026-11-01", overall: 6, groupsKnown: false, groups: {} });
  });
});
