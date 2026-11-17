import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createScaleMeasurement, type ScaleMeasurement, type ScaleMeasurementInput } from "@sinew/domain";
import { validateRecord, type StoredRecord } from "./record";
import {
  BODY_COMPOSITION_SETTINGS_COLLECTION,
  BODY_COMPOSITION_SETTINGS_ID,
  bodyCompositionSettingsFromData,
  bodyCompositionSettingsToData,
  findBodyCompositionSettings,
  SCALE_COLLECTION_SCHEMAS,
  SCALE_MEASUREMENTS_COLLECTION,
  scaleMeasurementFromData,
  scaleMeasurementToData,
} from "./scale-records";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { stamp, uuid } from "./test-support/fixtures";

/* Synthetic numbers only: no measurement of a real person. */

const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

function measurement(patch: Partial<ScaleMeasurementInput> = {}): ScaleMeasurement {
  const made = createScaleMeasurement({
    id: uuid(1),
    day: "2026-11-10" as never,
    minuteOfDay: 450,
    weightKg: 70.3,
    impedance50kHzOhm: 512.3,
    impedance250kHzOhm: 401.1,
    heartRateBpm: 75,
    standard: true,
    ...patch,
  });
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

describe("scale_measurements: the raw weighing round trips", () => {
  it("comes back equal after JSON, complete or with one frequency, standard or not", () => {
    for (const m of [
      measurement(),
      measurement({ impedance250kHzOhm: undefined, heartRateBpm: undefined }),
      measurement({ standard: false, nonStandardReason: "after-training", note: "n", deviceModel: "S400", firmwareSmoothed: false }),
    ]) {
      expect(scaleMeasurementFromData(json(scaleMeasurementToData(m)))).toEqual({ ok: true, value: m });
    }
  });

  it("writes the provenance as measured and nothing derived", () => {
    const data = scaleMeasurementToData(measurement()) as Record<string, unknown>;
    expect(data["provenance"]).toBe("measured");
    expect(Object.keys(data).some((k) => /fat|ffm|lean|water/i.test(k))).toBe(false);
  });

  it("holds for generated weighings", () => {
    fc.assert(
      fc.property(fc.double({ min: 20, max: 300, noNaN: true }), fc.double({ min: 100, max: 1500, noNaN: true }), fc.integer({ min: 0, max: 1439 }), fc.boolean(), (w, z, minute, standard) => {
        const m = measurement({ weightKg: w, impedance50kHzOhm: z, minuteOfDay: minute, standard });
        expect(scaleMeasurementFromData(json(scaleMeasurementToData(m)))).toEqual({ ok: true, value: m });
      }),
      { seed: 20261117, numRuns: 100 },
    );
  });
});

describe("scale_measurements: hostile data is refused with one line", () => {
  const good = scaleMeasurementToData(measurement()) as Record<string, unknown>;
  const refused = (patch: Record<string, unknown>): string => {
    const r = scaleMeasurementFromData({ ...good, ...patch });
    if (r.ok) throw new Error("expected a refusal");
    expect(r.error).not.toContain("\n");
    return r.error;
  };

  it("names the field or the rule", () => {
    expect(refused({ impedance50kHzOhm: 0 })).toContain("invalid-impedance");
    expect(refused({ heartRateBpm: 999 })).toContain("invalid-heart-rate");
    expect(refused({ minuteOfDay: 1440 })).toContain("invalid-minute");
    expect(refused({ day: "2026-02-30" })).toContain("day");
    expect(refused({ provenance: "estimated" })).toContain("provenance");
    expect(refused({ standard: "yes" })).toContain("standard");
    expect(refused({ weightKg: null })).toContain("weightKg");
  });

  it("validateRecord quarantines a broken record and keeps a good one", () => {
    const rec = (data: unknown): StoredRecord => ({ collection: SCALE_MEASUREMENTS_COLLECTION, id: uuid(1), data: data as StoredRecord["data"], hlc: stamp(1), deleted: false });
    expect(validateRecord(rec(good), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(rec({ ...good, impedance50kHzOhm: 5000 }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
  });
});

describe("body_composition_settings: the switch and the external reference", () => {
  const rec = (data: unknown, deleted = false): StoredRecord => ({
    collection: BODY_COMPOSITION_SETTINGS_COLLECTION,
    id: BODY_COMPOSITION_SETTINGS_ID,
    data: data as StoredRecord["data"],
    hlc: stamp(1),
    deleted,
  });

  it("round trips with and without a reference", () => {
    for (const settings of [{ estimateEnabled: false }, { estimateEnabled: true, reference: { day: "2026-10-12" as never, bodyFatPercent: 14.5, method: "dxa" as const } }]) {
      expect(bodyCompositionSettingsFromData(json(bodyCompositionSettingsToData(settings)))).toEqual({ ok: true, value: settings });
    }
  });

  it("is off when there is no record, or a deleted one; an invalid one is reported, not guessed", () => {
    expect(findBodyCompositionSettings([])).toEqual({ status: "missing" });
    expect(findBodyCompositionSettings([rec({ estimateEnabled: true }, true)])).toEqual({ status: "missing" });
    expect(findBodyCompositionSettings([rec({ estimateEnabled: true })])).toEqual({ status: "ok", settings: { estimateEnabled: true } });
    expect(findBodyCompositionSettings([rec({ estimateEnabled: "yes" })]).status).toBe("invalid");
  });

  it("refuses an unreal day, a body fat outside 2..70 and an unknown method", () => {
    const ref = (patch: Record<string, unknown>) => bodyCompositionSettingsFromData({ estimateEnabled: true, reference: { day: "2026-10-12", bodyFatPercent: 14.5, method: "dxa", ...patch } });
    expect(ref({ day: "2026-13-01" }).ok).toBe(false);
    for (const bad of [1.9, 70.1, Number.NaN]) expect(ref({ bodyFatPercent: bad }).ok).toBe(false);
    expect(ref({ method: "guess" }).ok).toBe(false);
    expect(ref({ bodyFatPercent: 2 }).ok).toBe(true);
  });

  it("both collections are registered with the domain bridges", () => {
    expect(Object.keys(SCALE_COLLECTION_SCHEMAS)).toEqual([SCALE_MEASUREMENTS_COLLECTION, BODY_COMPOSITION_SETTINGS_COLLECTION]);
    for (const name of Object.keys(SCALE_COLLECTION_SCHEMAS)) expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).toContain(name);
  });
});
