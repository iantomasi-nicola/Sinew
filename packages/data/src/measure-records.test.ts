import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BODY_SITES, createBodyMeasurement, isIsoDate, type BodyMeasurement, type BodySite } from "@sinew/domain";
import { bodyMeasurementFromData, bodyMeasurementToData, MEASURE_COLLECTION_SCHEMAS } from "./measure-records";
import { validateRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { stamp, uuid } from "./test-support/fixtures";

const measurement = (patch: Partial<Parameters<typeof createBodyMeasurement>[0]> = {}): BodyMeasurement => {
  const made = createBodyMeasurement({ id: uuid(1), day: "2026-10-01" as never, site: "waist", valueCm: 80.5, ...patch });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const rec = (data: unknown) => ({ collection: "body_measurements", id: uuid(1), data, hlc: stamp(1), deleted: false });

describe("body measurements: round trip through createBodyMeasurement", () => {
  it("comes back equal after JSON, with and without a note", () => {
    for (const m of [measurement(), measurement({ note: "morning, relaxed" })]) {
      expect(bodyMeasurementFromData(JSON.parse(JSON.stringify(bodyMeasurementToData(m))))).toEqual({ ok: true, value: m });
    }
  });

  it("holds for generated measurements", () => {
    fc.assert(
      fc.property(fc.constantFrom<BodySite>(...BODY_SITES), fc.double({ min: 0.1, max: 300, noNaN: true }), fc.integer({ min: 1, max: 28 }), (site, v, d) => {
        const day = `2026-02-${String(d).padStart(2, "0")}`;
        if (!isIsoDate(day)) throw new Error(day);
        const m = measurement({ site, valueCm: v, day });
        expect(bodyMeasurementFromData(JSON.parse(JSON.stringify(bodyMeasurementToData(m))))).toEqual({ ok: true, value: m });
      }),
      { seed: 20261028, numRuns: 100 },
    );
  });

  it("writes the unit in the field name and no origin or derived number", () => {
    expect(bodyMeasurementToData(measurement())).toEqual({ id: uuid(1), day: "2026-10-01", site: "waist", valueCm: 80.5 });
  });
});

describe("body measurements: hostile data is refused with one line", () => {
  const good = bodyMeasurementToData(measurement()) as Record<string, unknown>;
  const refused = (patch: Record<string, unknown>) => {
    const r = bodyMeasurementFromData({ ...good, ...patch });
    if (r.ok) throw new Error("expected a refusal");
    expect(r.error).not.toContain("\n");
    return r.error;
  };

  it("names the field or the rule", () => {
    expect(refused({ site: "biceps" })).toContain("site");
    expect(refused({ day: "2026-02-30" })).toContain("day");
    expect(refused({ valueCm: 0 })).toContain("invalid-value");
    expect(refused({ valueCm: -3 })).toContain("invalid-value");
    expect(refused({ valueCm: 9999 })).toContain("invalid-value");
    expect(refused({ valueCm: "80" })).toContain("valueCm");
    expect(refused({ id: "not-a-uuid" })).toContain("id");
    expect(refused({ note: "x".repeat(501) })).toContain("invalid-note");
  });

  it("refuses non-objects and ignores unknown fields", () => {
    for (const bad of [null, undefined, 3, "x", []]) expect(bodyMeasurementFromData(bad).ok).toBe(false);
    expect(bodyMeasurementFromData({ ...good, extra: 1, unit: "inch" }).ok).toBe(true);
  });
});

describe("body measurements: registration", () => {
  it("is registered as body_measurements and reaches the gate of the store", () => {
    expect(Object.keys(MEASURE_COLLECTION_SCHEMAS)).toEqual(["body_measurements"]);
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).toContain("body_measurements");
    const data = bodyMeasurementToData(measurement());
    expect(validateRecord(rec(data), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(rec({ ...(data as object), valueCm: 0 }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
    expect(validateRecord({ ...rec(null), deleted: true }, ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
  });
});
