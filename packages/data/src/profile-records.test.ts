import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  ACTIVITY_LEVELS,
  ATHLETE_SEXES,
  PROFILE_ENERGY_OFFSET_LIMIT_KCAL,
  PROFILE_HEIGHT_MAX_CM,
  PROFILE_HEIGHT_MIN_CM,
  PROFILE_PROVENANCES,
  createAthleteProfile,
  fromDayNumber,
  type AthleteProfile,
  type AthleteProfileInput,
} from "@sinew/domain";
import { ingestRemote } from "./ingest";
import { createMemoryStore } from "./memory-store";
import { ATHLETE_PROFILE_ID, findAthleteProfile, PROFILE_COLLECTION, PROFILE_COLLECTION_SCHEMAS, profileFromData, profileToData } from "./profile-records";
import { validateRecord, type StoredRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { makeContext, stamp, uuid } from "./test-support/fixtures";

// Synthetic data only.
const make = (input: AthleteProfileInput): AthleteProfile => {
  const made = createAthleteProfile(input);
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const rec = (data: unknown, id = ATHLETE_PROFILE_ID, deleted = false): StoredRecord => ({ collection: PROFILE_COLLECTION, id, data: data as StoredRecord["data"], hlc: stamp(1), deleted });
const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

const dayArb = fc.integer({ min: -25_000, max: 25_000 }).map(fromDayNumber);
const nullable = <T>(arb: fc.Arbitrary<T>): fc.Arbitrary<T | null> => fc.option(arb, { nil: null });
const inputArb: fc.Arbitrary<AthleteProfileInput> = fc.record({
  sex: nullable(fc.constantFrom(...ATHLETE_SEXES)),
  birth: nullable(fc.oneof(dayArb.map((d) => ({ kind: "date" as const, d })), fc.record({ kind: fc.constant("age" as const), years: fc.integer({ min: 0, max: 120 }), on: dayArb }))),
  heightCm: nullable(fc.double({ min: PROFILE_HEIGHT_MIN_CM, max: PROFILE_HEIGHT_MAX_CM, noNaN: true })),
  heightProvenance: fc.constantFrom(...PROFILE_PROVENANCES),
  activityLevel: nullable(fc.constantFrom(...ACTIVITY_LEVELS)),
  energyOffsetKcal: nullable(fc.integer({ min: -PROFILE_ENERGY_OFFSET_LIMIT_KCAL, max: PROFILE_ENERGY_OFFSET_LIMIT_KCAL })),
}).map(({ birth, ...rest }) => ({
  ...rest,
  birthDate: birth?.kind === "date" ? birth.d : null,
  declaredAge: birth?.kind === "age" ? { years: birth.years, on: birth.on } : null,
}));

/** Second road: the data the bridge must write, built from the input alone (not from the domain value). */
function expectedData(input: AthleteProfileInput): Record<string, unknown> {
  const out: Record<string, unknown> = { id: ATHLETE_PROFILE_ID };
  if (input.sex != null) out["sex"] = input.sex;
  if (input.birthDate != null) out["birthDate"] = input.birthDate;
  if (input.declaredAge != null) out["declaredAge"] = { years: input.declaredAge.years, on: input.declaredAge.on };
  if (input.heightCm != null) {
    out["heightCm"] = input.heightCm;
    out["heightProvenance"] = input.heightProvenance ?? "declared";
  }
  if (input.activityLevel != null) out["activityLevel"] = input.activityLevel;
  if (input.energyOffsetKcal != null) out["energyOffsetKcal"] = input.energyOffsetKcal;
  return out;
}

describe("profile bridge: round trip", () => {
  it("a full profile comes back equal after JSON", () => {
    const p = make({ sex: "male", birthDate: "1996-10-28" as never, heightCm: 178, heightProvenance: "measured", activityLevel: "high", energyOffsetKcal: -250 });
    expect(profileToData(p)).toEqual({ id: ATHLETE_PROFILE_ID, sex: "male", birthDate: "1996-10-28", heightCm: 178, heightProvenance: "measured", activityLevel: "high", energyOffsetKcal: -250 });
    expect(profileFromData(json(profileToData(p)))).toEqual({ ok: true, value: p });
  });

  it("an empty profile writes only its id: unknown is absent, never 0", () => {
    expect(profileToData(make({}))).toEqual({ id: ATHLETE_PROFILE_ID });
    expect(profileFromData({})).toEqual({ ok: true, value: make({}) });
  });

  it("writes what the input says and reads back the same value (two roads, property)", () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const p = make(input);
        const data = profileToData(p);
        expect(data).toEqual(expectedData(input));
        expect(profileFromData(json(data))).toEqual({ ok: true, value: p });
      }),
      { seed: 20261028, numRuns: 300 },
    );
  });
});

describe("profile bridge: the record the energy screen already writes", () => {
  it("reads it unchanged (no id in the data, height declared)", () => {
    const old = { sex: "female", birthDate: "1990-04-01", heightCm: 165, energyOffsetKcal: 200 };
    expect(profileFromData(old)).toEqual({ ok: true, value: make({ sex: "female", birthDate: "1990-04-01" as never, heightCm: 165, energyOffsetKcal: 200 }) });
    expect(validateRecord(rec(old), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
  });

  it("explicit nulls are unknown too", () => {
    expect(profileFromData({ sex: null, birthDate: null, declaredAge: null, heightCm: null, activityLevel: null, energyOffsetKcal: null })).toEqual({ ok: true, value: make({}) });
  });
});

describe("profile bridge: hostile data is refused with one line", () => {
  const refused = (data: unknown): string => {
    const r = profileFromData(data);
    if (r.ok) throw new Error("expected a refusal");
    expect(r.error).not.toContain("\n");
    return r.error;
  };

  it("names the field or the rule", () => {
    expect(refused({ sex: "x" })).toContain("sex");
    expect(refused({ birthDate: "1990-02-30" })).toContain("birthDate");
    expect(refused({ declaredAge: { years: 30, on: "2026-13-01" } })).toContain("declaredAge.on");
    expect(refused({ declaredAge: { years: 30.5, on: "2026-10-01" } })).toContain("invalid-age");
    expect(refused({ birthDate: "1990-01-01", declaredAge: { years: 30, on: "2020-01-01" } })).toContain("birth-date-and-age");
    expect(refused({ heightCm: 0 })).toContain("invalid-height");
    expect(refused({ heightCm: 1.78 })).toContain("invalid-height");
    expect(refused({ heightCm: "178" })).toContain("heightCm");
    expect(refused({ heightCm: 178, heightProvenance: "derived" })).toContain("heightProvenance");
    expect(refused({ activityLevel: "pro" })).toContain("activityLevel");
    expect(refused({ energyOffsetKcal: 5000 })).toContain("invalid-energy-offset");
    expect(refused({ id: uuid(7) })).toContain("id");
  });

  it("refuses non-objects and ignores unknown fields", () => {
    for (const bad of [null, undefined, 3, "x", []]) expect(profileFromData(bad).ok).toBe(false);
    expect(profileFromData({ heightCm: 170, nickname: "n" }).ok).toBe(true);
  });

  it("ingestRemote quarantines a broken profile with its payload and keeps the valid one out of harm", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store, { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    const bad = rec({ heightCm: 0 });
    const summary = await ingestRemote(ctx, [bad], 1);
    expect(summary).toEqual({ ok: true, value: { applied: 0, ignored: 0, quarantined: 1 } });
    const entries = await store.listQuarantine();
    expect(entries[0]).toMatchObject({ source: "remote", code: "invalid-record", payload: bad });
    expect(entries[0]?.reason).toContain("invalid-height");
    expect(await store.list(PROFILE_COLLECTION)).toEqual([]);
  });
});

describe("profile bridge: one record per user", () => {
  it("finds the live record under the fixed id, and says missing or invalid otherwise", () => {
    const good = rec(profileToData(make({ heightCm: 180 })));
    expect(findAthleteProfile([good])).toEqual({ status: "ok", profile: make({ heightCm: 180 }) });
    expect(findAthleteProfile([])).toEqual({ status: "missing" });
    expect(findAthleteProfile([rec(null, ATHLETE_PROFILE_ID, true)])).toEqual({ status: "missing" });
    expect(findAthleteProfile([rec(profileToData(make({ heightCm: 180 })), uuid(3))])).toEqual({ status: "missing" });
    const invalid = findAthleteProfile([rec({ heightCm: 0 })]);
    expect(invalid.status).toBe("invalid");
  });

  it("is registered as profile and reaches the gate of the store; data naming another id is refused", () => {
    expect(Object.keys(PROFILE_COLLECTION_SCHEMAS)).toEqual(["profile"]);
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).toContain("profile");
    expect(validateRecord(rec(profileToData(make({ sex: "male" }))), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(rec({ heightCm: 0 }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
    expect(validateRecord(rec(profileToData(make({})), uuid(3)), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
    expect(validateRecord(rec(null, ATHLETE_PROFILE_ID, true), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
  });
});
