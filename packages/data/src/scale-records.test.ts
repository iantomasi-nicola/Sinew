import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createScaleMeasurement, type ScaleMeasurement, type ScaleMeasurementInput } from "@sinew/domain";
import { validateRecord, type StoredRecord } from "./record";
import {
  BODY_COMPOSITION_REFERENCES_COLLECTION,
  bodyCompositionReferenceFromData,
  bodyCompositionReferenceToData,
  findBodyCompositionReferences,
  BODY_COMPOSITION_SETTINGS_COLLECTION,
  BODY_COMPOSITION_SETTINGS_ID,
  bodyCompositionSettingsFromData,
  LEGACY_REFERENCE_ID,
  MAX_REFERENCES,
  bodyCompositionSettingsToData,
  findBodyCompositionSettings,
  SCALE_COLLECTION_SCHEMAS,
  SCALE_MEASUREMENTS_COLLECTION,
  scaleMeasurementFromData,
  scaleMeasurementToData,
  type BodyCompositionReference,
} from "./scale-records";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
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
      measurement({ impedance250kHzOhm: undefined }),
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
    expect(refused({ minuteOfDay: 1440 })).toContain("invalid-minute");
    expect(refused({ day: "2026-02-30" })).toContain("day");
    expect(refused({ provenance: "estimated" })).toContain("provenance");
    expect(refused({ standard: "yes" })).toContain("standard");
    expect(refused({ weightKg: null })).toContain("weightKg");
  });

  it("a record saved before the heart rate was dropped still reads: the field is ignored, never an error, and is not written back", () => {
    for (const hr of [75, 999, "x"]) {
      const read = scaleMeasurementFromData({ ...good, heartRateBpm: hr });
      expect(read.ok).toBe(true);
      expect(read.ok && "heartRateBpm" in read.value).toBe(false);
      expect(read.ok && "heartRateBpm" in (scaleMeasurementToData(read.value) as Record<string, unknown>)).toBe(false);
    }
  });

  it("validateRecord quarantines a broken record and keeps a good one", () => {
    const rec = (data: unknown): StoredRecord => ({ collection: SCALE_MEASUREMENTS_COLLECTION, id: uuid(1), data: data as StoredRecord["data"], hlc: stamp(1), deleted: false });
    expect(validateRecord(rec(good), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(rec({ ...good, impedance50kHzOhm: 5000 }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
  });
});

describe("body_composition_settings: the switch (version 3) and the references an older record still holds (SCI-BC-05, SNW-1302)", () => {
  const rec = (data: unknown, deleted = false): StoredRecord => ({
    collection: BODY_COMPOSITION_SETTINGS_COLLECTION,
    id: BODY_COMPOSITION_SETTINGS_ID,
    data: data as StoredRecord["data"],
    hlc: stamp(1),
    deleted,
  });
  const dxa = { id: uuid(11), day: "2026-10-12" as never, bodyFatPercent: 14.5, source: "dxa" as const };
  const app = { id: uuid(12), day: "2026-11-02" as never, bodyFatPercent: 16, source: "xiaomi_app" as const };

  it("writes version 3 with the switch only, and reads version 2 with its references (still there, to be migrated)", () => {
    for (const estimateEnabled of [true, false]) {
      const data = bodyCompositionSettingsToData({ estimateEnabled }) as Record<string, unknown>;
      expect(data).toEqual({ version: 3, estimateEnabled });
      expect(bodyCompositionSettingsFromData(json(data))).toEqual({ ok: true, value: { estimateEnabled, references: [] } });
    }
    const v2 = { version: 2, estimateEnabled: true, references: [dxa, app, { ...dxa, id: uuid(13), source: "skinfold" }, { ...app, id: uuid(14), source: "other" }] };
    expect(bodyCompositionSettingsFromData(json(v2))).toEqual({ ok: true, value: { estimateEnabled: true, references: v2.references } });
  });

  it("migrates version 1 (one reference with method) without losing it: same day and value, skinfolds -> skinfold, fixed id", () => {
    const old = (method: string) => ({ estimateEnabled: true, reference: { day: "2026-10-12", bodyFatPercent: 14.5, method } });
    expect(bodyCompositionSettingsFromData(old("dxa"))).toEqual({ ok: true, value: { estimateEnabled: true, references: [{ id: LEGACY_REFERENCE_ID, day: "2026-10-12", bodyFatPercent: 14.5, source: "dxa" }] } });
    const skin = bodyCompositionSettingsFromData(old("skinfolds"));
    expect(skin.ok && skin.value.references[0]?.source).toBe("skinfold");
    const other = bodyCompositionSettingsFromData(old("other"));
    expect(other.ok && other.value.references[0]?.source).toBe("other");
    // The next save is version 3 (switch only): the reference has gone to its own record by then.
    if (!skin.ok) throw new Error(skin.error);
    expect(bodyCompositionSettingsFromData(json(bodyCompositionSettingsToData(skin.value)))).toEqual({ ok: true, value: { estimateEnabled: true, references: [] } });
    // A version 1 record with no reference, and the bare switch, still read.
    expect(bodyCompositionSettingsFromData({ estimateEnabled: false })).toEqual({ ok: true, value: { estimateEnabled: false, references: [] } });
    // An old invalid reference is still refused (quarantine), not repaired.
    expect(bodyCompositionSettingsFromData(old("guess")).ok).toBe(false);
  });

  it("is off when there is no record, or a deleted one; an invalid one is reported, not guessed", () => {
    expect(findBodyCompositionSettings([])).toEqual({ status: "missing" });
    expect(findBodyCompositionSettings([rec({ estimateEnabled: true }, true)])).toEqual({ status: "missing" });
    expect(findBodyCompositionSettings([rec({ estimateEnabled: true })])).toEqual({ status: "ok", settings: { estimateEnabled: true, references: [] } });
    expect(findBodyCompositionSettings([rec({ estimateEnabled: "yes" })]).status).toBe("invalid");
    expect(findBodyCompositionSettings([rec({ version: 4, estimateEnabled: true })]).status).toBe("invalid");
  });

  it("refuses an unreal day, a body fat outside 2..70, an unknown source, a duplicated id, a bad id and too many references", () => {
    const one = (patch: Record<string, unknown>) => bodyCompositionSettingsFromData({ version: 2, estimateEnabled: true, references: [{ id: uuid(11), day: "2026-10-12", bodyFatPercent: 14.5, source: "dxa", ...patch }] });
    expect(one({ day: "2026-13-01" }).ok).toBe(false);
    for (const bad of [1.9, 70.1, Number.NaN]) expect(one({ bodyFatPercent: bad }).ok).toBe(false);
    expect(one({ source: "guess" }).ok).toBe(false);
    expect(one({ source: "skinfolds" }).ok).toBe(false);
    expect(one({ id: "not-an-id" }).ok).toBe(false);
    expect(one({ bodyFatPercent: 2 }).ok).toBe(true);
    const twice = bodyCompositionSettingsFromData({ version: 2, estimateEnabled: true, references: [dxa, dxa] });
    expect(twice.ok ? "" : twice.error).toContain("duplicated");
    const many = Array.from({ length: MAX_REFERENCES + 1 }, (_, i) => ({ ...dxa, id: uuid(100 + i) }));
    expect(bodyCompositionSettingsFromData({ version: 2, estimateEnabled: true, references: many }).ok).toBe(false);
  });

  it("both collections are registered with the domain bridges", () => {
    expect(Object.keys(SCALE_COLLECTION_SCHEMAS)).toEqual([SCALE_MEASUREMENTS_COLLECTION, BODY_COMPOSITION_SETTINGS_COLLECTION, BODY_COMPOSITION_REFERENCES_COLLECTION]);
    for (const name of Object.keys(SCALE_COLLECTION_SCHEMAS)) expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).toContain(name);
  });
});

describe("body_composition_references: one record per reference (SNW-1302)", () => {
  const dxa = { id: uuid(11), day: "2026-10-12" as never, bodyFatPercent: 14.5, source: "dxa" as const };
  const app = { id: uuid(12), day: "2026-11-02" as never, bodyFatPercent: 16, source: "xiaomi_app" as const };
  const settingsRecord = (data: unknown): StoredRecord => ({ collection: BODY_COMPOSITION_SETTINGS_COLLECTION, id: BODY_COMPOSITION_SETTINGS_ID, data: data as StoredRecord["data"], hlc: stamp(1), deleted: false });
  const refRecord = (r: BodyCompositionReference, deleted = false): StoredRecord => ({ collection: BODY_COMPOSITION_REFERENCES_COLLECTION, id: r.id, data: deleted ? null : (bodyCompositionReferenceToData(r) as StoredRecord["data"]), hlc: stamp(2), deleted });

  it("round trips and refuses what the old list refused", () => {
    expect(bodyCompositionReferenceFromData(json(bodyCompositionReferenceToData(dxa)))).toEqual({ ok: true, value: dxa });
    for (const patch of [{ day: "2026-13-01" }, { bodyFatPercent: 1.9 }, { bodyFatPercent: 70.1 }, { source: "guess" }, { id: "x" }]) {
      expect(bodyCompositionReferenceFromData({ ...dxa, ...patch }).ok).toBe(false);
    }
  });

  it("two devices adding one reference each offline both survive: they are two records, not one overwritten list", () => {
    const merged = findBodyCompositionReferences([], [refRecord(dxa), refRecord(app)]);
    expect(merged.map((r) => r.id).sort()).toEqual([dxa.id, app.id].sort());
  });

  it("an older settings record's references still count until a record of the same id exists, and a deleted record keeps its id out", () => {
    const old = settingsRecord({ version: 2, estimateEnabled: true, references: [dxa, app] });
    expect(findBodyCompositionReferences([old], []).map((r) => r.id)).toEqual([dxa.id, app.id]);
    // A migrated one is not counted twice (the record wins).
    expect(findBodyCompositionReferences([old], [refRecord({ ...dxa, bodyFatPercent: 15 })]).filter((r) => r.id === dxa.id)).toEqual([{ ...dxa, bodyFatPercent: 15 }]);
    // Deleting a reference whose copy is still in the old record does not bring it back.
    expect(findBodyCompositionReferences([old], [refRecord(dxa, true)]).map((r) => r.id)).toEqual([app.id]);
  });

  it("skips an unreadable record instead of failing the others", () => {
    const broken: StoredRecord = { ...refRecord(dxa), data: { id: dxa.id } as StoredRecord["data"] };
    expect(findBodyCompositionReferences([], [broken, refRecord(app)]).map((r) => r.id)).toEqual([app.id]);
  });
});
