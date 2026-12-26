import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  FILL_PREFERENCES_COLLECTION,
  FILL_PREFERENCES_COLLECTION_SCHEMAS,
  FILL_PREFERENCES_ID,
  FILL_PREFERENCES_MAX_MEALS,
  fillPreferencesFromData,
  fillPreferencesToData,
  findFillPreferences,
  isFillPreferencesEmpty,
} from "./fill-preferences-records";
import { validateRecord, type StoredRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
import { stamp } from "./test-support/fixtures";

// Synthetic data only.
const rec = (data: unknown, deleted = false): StoredRecord => ({ collection: FILL_PREFERENCES_COLLECTION, id: FILL_PREFERENCES_ID, data: data as StoredRecord["data"], hlc: stamp(1), deleted });
const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("fill_preferences: ignore the pantry (SNW-1012)", () => {
  it("round trips and an absent flag reads as «use the pantry»", () => {
    expect(fillPreferencesFromData(json(fillPreferencesToData({ shares: {}, ignorePantry: true })))).toEqual({ ok: true, value: { shares: {}, ignorePantry: true } });
    expect(fillPreferencesFromData({ shares: { Pranzo: 40 } })).toEqual({ ok: true, value: { shares: { Pranzo: 40 } } });
  });
  it("refuses a flag that is not a boolean", () => {
    expect(fillPreferencesFromData({ ignorePantry: "yes" }).ok).toBe(false);
  });
});

describe("fill_preferences: the meals to leave empty and the variety (SNW-941)", () => {
  it("round trips and an absent field means «no choice»", () => {
    const preferences = { shares: {}, skippedMeals: ["snack"], maxConsecutiveDays: 2 };
    expect(fillPreferencesFromData(json(fillPreferencesToData(preferences)))).toEqual({ ok: true, value: preferences });
    expect(fillPreferencesFromData({ shares: {} })).toEqual({ ok: true, value: { shares: {} } });
    expect(fillPreferencesToData({ shares: {}, skippedMeals: [] })).toEqual({ shares: {} });
  });
  it("refuses a bad meal name, duplicates and a run of days outside 1..7", () => {
    expect(fillPreferencesFromData({ skippedMeals: [""] }).ok).toBe(false);
    expect(fillPreferencesFromData({ skippedMeals: ["snack", "snack"] }).ok).toBe(false);
    for (const days of [0, 8, 2.5, -1]) expect(fillPreferencesFromData({ maxConsecutiveDays: days }).ok).toBe(false);
  });
  it("says when nothing is chosen", () => {
    expect(isFillPreferencesEmpty({ shares: {} })).toBe(true);
    expect(isFillPreferencesEmpty({ shares: {}, skippedMeals: ["snack"] })).toBe(false);
    expect(isFillPreferencesEmpty({ shares: { Pranzo: 40 } })).toBe(false);
  });
});

describe("fill_preferences: the shares of the day the person chose", () => {
  it("round trips, with the meal labels as the plan writes them", () => {
    const preferences = { shares: { Colazione: 30, Pranzo: 40, lunch: 33.5 } };
    expect(fillPreferencesFromData(json(fillPreferencesToData(preferences)))).toEqual({ ok: true, value: preferences });
  });

  it("an empty record is valid (nothing chosen) and a record without shares reads the same", () => {
    expect(fillPreferencesFromData({})).toEqual({ ok: true, value: { shares: {} } });
    expect(fillPreferencesFromData({ shares: {} })).toEqual({ ok: true, value: { shares: {} } });
  });

  it("trims labels and refuses what is not a share, in one line", () => {
    expect(fillPreferencesFromData({ shares: { " Cena ": 20 } })).toEqual({ ok: true, value: { shares: { Cena: 20 } } });
    for (const bad of [0, 0.5, -3, 101, 1e9]) expect(fillPreferencesFromData({ shares: { Cena: bad } }).ok).toBe(false);
    expect(fillPreferencesFromData({ shares: { Cena: "20" } }).ok).toBe(false);
    expect(fillPreferencesFromData({ shares: { "": 20 } })).toEqual({ ok: false, error: "shares: invalid meal name" });
    expect(fillPreferencesFromData({ shares: { ["x".repeat(41)]: 20 } }).ok).toBe(false);
    expect(fillPreferencesFromData({ shares: { Cena: 20, " Cena": 30 } })).toEqual({ ok: false, error: "shares.Cena: duplicate meal" });
    const many = Object.fromEntries(Array.from({ length: FILL_PREFERENCES_MAX_MEALS + 1 }, (_, i) => [`m${String(i)}`, 10]));
    expect(fillPreferencesFromData({ shares: many }).ok).toBe(false);
    // A `__proto__` key never becomes a meal (and never touches the prototype).
    const proto = fillPreferencesFromData(JSON.parse('{"shares":{"__proto__":20}}'));
    expect(proto.ok && Object.keys(proto.value.shares)).toEqual([]);
  });

  it("is found under the fixed id; a deleted one is missing, an invalid one says why and stays in the store", () => {
    expect(findFillPreferences([])).toEqual({ status: "missing" });
    expect(findFillPreferences([rec({ shares: { Cena: 20 } })])).toEqual({ status: "ok", preferences: { shares: { Cena: 20 } } });
    expect(findFillPreferences([rec({ shares: { Cena: 20 } }, true)])).toEqual({ status: "missing" });
    expect(findFillPreferences([rec({ shares: { Cena: 0 } })]).status).toBe("invalid");
  });

  it("is a collection the data layer validates, like every other", () => {
    expect(Object.keys(FILL_PREFERENCES_COLLECTION_SCHEMAS)).toEqual([FILL_PREFERENCES_COLLECTION]);
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).toContain(FILL_PREFERENCES_COLLECTION);
    expect(validateRecord(rec({ shares: { Cena: 20 } }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(rec({ shares: { Cena: 500 } }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
  });

  it("round trips any valid choice (property)", () => {
    fc.assert(
      fc.property(fc.dictionary(fc.string({ minLength: 1, maxLength: 20 }).filter((s) => s.trim() === s && s !== "" && s !== "__proto__"), fc.integer({ min: 1, max: 100 }), { maxKeys: 8 }), (shares) => {
        expect(fillPreferencesFromData(json(fillPreferencesToData({ shares })))).toEqual({ ok: true, value: { shares } });
      }),
      { seed: 20261116, numRuns: 100 },
    );
  });
});
