import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createDailyWellness, type DailyWellness, type DailyWellnessInput } from "@sinew/domain";
import { dailyWellnessFromData, dailyWellnessToData, WELLNESS_COLLECTION_SCHEMAS } from "./wellness-records";
import { validateRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { stamp, uuid } from "./test-support/fixtures";

const wellness = (patch: Partial<DailyWellnessInput> = {}): DailyWellness => {
  const made = createDailyWellness({ id: uuid(1), day: "2026-10-01" as never, ...patch });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const rec = (data: unknown) => ({ collection: "daily_wellness", id: uuid(1), data, hlc: stamp(1), deleted: false });

const full = (): DailyWellness =>
  wellness({
    restingHeartRate: { value: 52, source: "user", alternative: { value: 50, source: "intervals" } },
    hrv: { value: 64.5, source: "device", method: "rmssd" },
    sleepMinutes: { value: 431, source: "device" },
    waterMl: { value: 0, source: "user" },
    doms: { value: 3, source: "user" },
    mood: { value: 4, source: "user" },
    energy: { value: 2, source: "user" },
    stress: { value: 1, source: "user" },
    productivity: { value: 5, source: "user" },
    note: "slow morning",
  });

describe("daily wellness: round trip through createDailyWellness", () => {
  it("an empty day and a full day come back equal after JSON", () => {
    for (const w of [wellness(), full()]) {
      expect(dailyWellnessFromData(JSON.parse(JSON.stringify(dailyWellnessToData(w))))).toEqual({ ok: true, value: w });
    }
  });

  it("holds for generated entries", () => {
    fc.assert(
      fc.property(
        fc.option(fc.integer({ min: 1, max: 300 }), { nil: undefined }),
        fc.option(fc.integer({ min: 1, max: 1440 }), { nil: undefined }),
        fc.option(fc.integer({ min: 0, max: 20000 }), { nil: undefined }),
        fc.constantFrom("user", "intervals", "device"),
        (rhr, sleep, water, source) => {
          const w = wellness({
            ...(rhr === undefined ? {} : { restingHeartRate: { value: rhr, source } }),
            ...(sleep === undefined ? {} : { sleepMinutes: { value: sleep, source } }),
            ...(water === undefined ? {} : { waterMl: { value: water, source } }),
          });
          expect(dailyWellnessFromData(JSON.parse(JSON.stringify(dailyWellnessToData(w))))).toEqual({ ok: true, value: w });
        },
      ),
      { seed: 20261028, numRuns: 100 },
    );
  });

  it("writes only what was recorded, with the unit in the name and no provenance", () => {
    expect(dailyWellnessToData(wellness())).toEqual({ id: uuid(1), day: "2026-10-01" });
    expect(dailyWellnessToData(wellness({ sleepMinutes: { value: 400, source: "device" } }))).toEqual({
      id: uuid(1),
      day: "2026-10-01",
      sleepMinutes: { value: 400, source: "device" },
    });
  });

  it("null reads as not recorded, never as 0", () => {
    const r = dailyWellnessFromData({ id: uuid(1), day: "2026-10-01", waterMl: null, sleepMinutes: null, note: null });
    expect(r).toEqual({ ok: true, value: wellness() });
  });
});

describe("daily wellness: hostile data is refused with one line", () => {
  const good = dailyWellnessToData(full()) as Record<string, unknown>;
  const refused = (patch: Record<string, unknown>) => {
    const r = dailyWellnessFromData({ ...good, ...patch });
    if (r.ok) throw new Error("expected a refusal");
    expect(r.error).not.toContain("\n");
    return r.error;
  };

  it("names the field or the rule", () => {
    expect(refused({ day: "2026-02-30" })).toContain("day");
    expect(refused({ id: "nope" })).toContain("id");
    expect(refused({ sleepMinutes: { value: 0, source: "device" } })).toContain("invalid-value");
    expect(refused({ sleepMinutes: { value: "8", source: "device" } })).toContain("sleepMinutes");
    expect(refused({ mood: { value: 6, source: "user" } })).toContain("invalid-value");
    expect(refused({ mood: { value: 3, source: "device" } })).toContain("user-only-field");
    expect(refused({ doms: { value: 11, source: "user" } })).toContain("invalid-value");
    expect(refused({ hrv: { value: 60, source: "device" } })).toContain("invalid-method");
    expect(refused({ hrv: { value: 60, source: "device", method: "magic" } })).toContain("invalid-method");
    expect(refused({ restingHeartRate: { value: 50, source: "robot" } })).toContain("invalid-source");
    expect(refused({ note: "x".repeat(141) })).toContain("invalid-note");
  });

  it("refuses non-objects and ignores unknown fields", () => {
    for (const bad of [null, undefined, 3, "x", []]) expect(dailyWellnessFromData(bad).ok).toBe(false);
    expect(dailyWellnessFromData({ ...good, extra: 1, recoveryScore: 80 }).ok).toBe(true);
  });
});

describe("daily wellness: registration", () => {
  it("is registered as daily_wellness and reaches the gate of the store", () => {
    expect(Object.keys(WELLNESS_COLLECTION_SCHEMAS)).toEqual(["daily_wellness"]);
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).toContain("daily_wellness");
    const data = dailyWellnessToData(full());
    expect(validateRecord(rec(data), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(rec({ ...(data as object), sleepMinutes: { value: 0, source: "device" } }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
    expect(validateRecord({ ...rec(null), deleted: true }, ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
  });
});
