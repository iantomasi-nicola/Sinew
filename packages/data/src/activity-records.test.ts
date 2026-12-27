import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ACTIVITY_SOURCES, createActivity, createDailySteps, isIsoDate, type Activity, type IsoDate } from "@sinew/domain";
import { activityFromData, activityToData, dailyStepsFromData, dailyStepsToData } from "./activity-records";
import { ACTIVITY_COLLECTION_SCHEMAS } from "./session-records";
import { validateRecord } from "./record";
import { stamp, uuid } from "./test-support/fixtures";

const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const full = (): Activity => {
  const r = createActivity({ id: uuid(1), source: "intervals", sport: "run", day: day("2026-10-20"), startMinute: 450, durationSeconds: 3600, distanceMeters: 10_000, elevationGainMeters: 80, avgHeartRate: 150, energyKcal: 700 });
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

describe("activities bridge", () => {
  it("round trips a full activity and one with only the required fields", () => {
    const a = full();
    expect(activityFromData(JSON.parse(JSON.stringify(activityToData(a))))).toEqual({ ok: true, value: a });
    const min = createActivity({ id: uuid(2), source: "manual", sport: "walk", day: day("2026-10-21"), durationSeconds: 600 });
    if (!min.ok) throw new Error(min.error);
    expect(activityFromData(activityToData(min.value))).toEqual({ ok: true, value: min.value });
    expect(Object.keys(activityToData(min.value) as object).sort()).toEqual(["day", "durationSeconds", "id", "source", "sport"]);
  });

  it("round trips any valid activity", () => {
    fc.assert(
      fc.property(fc.constantFrom(...ACTIVITY_SOURCES), fc.integer({ min: 1, max: 100_000 }), fc.option(fc.integer({ min: 0, max: 1439 }), { nil: undefined }), (source, seconds, start) => {
        const made = createActivity({ id: uuid(3), source, sport: "run", day: day("2026-10-22"), durationSeconds: seconds, ...(start === undefined ? {} : { startMinute: start }) });
        if (!made.ok) return;
        expect(activityFromData(JSON.parse(JSON.stringify(activityToData(made.value))))).toEqual({ ok: true, value: made.value });
      }),
    );
  });

  it.each([
    ["null", null],
    ["an impossible date", { ...(activityToData(full()) as object), day: "2026-02-30" }],
    ["a negative duration", { ...(activityToData(full()) as object), durationSeconds: -5 }],
    ["an unknown source", { ...(activityToData(full()) as object), source: "magic" }],
    ["a heart rate that is text", { ...(activityToData(full()) as object), avgHeartRate: "150" }],
  ])("refuses %s with a one-line message", (_n, data) => {
    const r = activityFromData(data);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).not.toContain("\n");
  });

  it("ignores fields written by a newer version", () => {
    expect(activityFromData({ ...(activityToData(full()) as object), futureField: 1 }).ok).toBe(true);
  });
});

describe("daily_steps bridge", () => {
  const steps = (): ReturnType<typeof createDailySteps> => createDailySteps({ id: uuid(9), day: day("2026-10-20"), steps: 8123 });

  it("round trips and carries the source, the provenance and the whole-day scope", () => {
    const made = steps();
    if (!made.ok) throw new Error(made.error);
    expect(made.value).toMatchObject({ source: "intervals", provenance: "measured", scope: "whole-day" });
    expect(dailyStepsFromData(JSON.parse(JSON.stringify(dailyStepsToData(made.value))))).toEqual({ ok: true, value: made.value });
  });

  it("keeps a typed total typed, and reads an old record without a source as intervals", () => {
    const typed = createDailySteps({ id: uuid(9), day: day("2026-10-20"), steps: 7000, source: "user" });
    if (!typed.ok) throw new Error(typed.error);
    expect(dailyStepsFromData(JSON.parse(JSON.stringify(dailyStepsToData(typed.value))))).toEqual({ ok: true, value: typed.value });
    const old = dailyStepsFromData({ id: uuid(9), day: "2026-10-20", steps: 7000 });
    expect(old.ok && old.value.source).toBe("intervals");
    expect(dailyStepsFromData({ id: uuid(9), day: "2026-10-20", steps: 7000, source: "robot" }).ok).toBe(false);
  });

  it("zero steps mean «not recorded»: refused, never stored as zero", () => {
    expect(createDailySteps({ id: uuid(9), day: day("2026-10-20"), steps: 0 })).toEqual({ ok: false, error: "invalid-steps" });
    expect(dailyStepsFromData({ id: uuid(9), day: "2026-10-20", steps: 0 }).ok).toBe(false);
  });

  it.each([[null], [{ id: uuid(9), day: "2026-13-01", steps: 5 }], [{ id: uuid(9), day: "2026-10-20", steps: 1.5 }], [{ id: uuid(9), day: "2026-10-20", steps: 999_999 }]])("refuses %j", (data) => {
    expect(dailyStepsFromData(data).ok).toBe(false);
  });
});

describe("collection registration", () => {
  it("a valid row passes validateRecord and a bad one says why", () => {
    const good = { collection: "activities", id: uuid(1), hlc: stamp(1), deleted: false, data: activityToData(full()) };
    expect(validateRecord(good, ACTIVITY_COLLECTION_SCHEMAS).ok).toBe(true);
    const bad = validateRecord({ ...good, data: { ...(activityToData(full()) as object), durationSeconds: -1 } }, ACTIVITY_COLLECTION_SCHEMAS);
    expect(bad.ok).toBe(false);
  });
});
