import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  findNutritionTargets,
  kcalReference,
  NUTRITION_TARGETS_COLLECTION,
  NUTRITION_TARGETS_COLLECTION_SCHEMAS,
  NUTRITION_TARGETS_ID,
  NUTRITION_TARGET_LIMIT,
  nutritionTargetsFromData,
  nutritionTargetsToData,
} from "./nutrition-targets-records";
import { validateRecord, type StoredRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { stamp, uuid } from "./test-support/fixtures";

// Synthetic data only.
const rec = (data: unknown, id = NUTRITION_TARGETS_ID, deleted = false): StoredRecord => ({ collection: NUTRITION_TARGETS_COLLECTION, id, data: data as StoredRecord["data"], hlc: stamp(1), deleted });
const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("nutrition_targets: the one place of the daily limits", () => {
  it("reads the record the Meal Plan wrote before this bridge existed, unchanged (no kcal source on record)", () => {
    const old = { kcal: { max: 400 }, protein: { min: 30 } };
    expect(nutritionTargetsFromData(old)).toEqual({ ok: true, value: { limits: { kcal: { max: 400 }, protein: { min: 30 } }, kcalSource: null } });
    expect(findNutritionTargets([rec(old)])).toEqual({ status: "ok", targets: { kcal: { max: 400 }, protein: { min: 30 } }, kcalSource: null });
  });

  it("round trips, with the source of the kcal limit when there is one", () => {
    const targets = { limits: { kcal: { min: 2000, max: 2400 }, fat: { max: 80 } }, kcalSource: "derived" } as const;
    expect(nutritionTargetsFromData(json(nutritionTargetsToData(targets)))).toEqual({ ok: true, value: targets });
  });

  it("an unset bound is absent (never 0), an empty range is dropped, and a source without a kcal limit is dropped", () => {
    const read = nutritionTargetsFromData({ kcal: {}, protein: { min: 0 }, kcalSource: "declared" });
    expect(read).toEqual({ ok: true, value: { limits: { protein: { min: 0 } }, kcalSource: null } });
    expect(nutritionTargetsToData({ limits: { protein: { min: 0 } }, kcalSource: "declared" })).toEqual({ protein: { min: 0 } });
    expect(nutritionTargetsToData({ limits: {}, kcalSource: null })).toEqual({});
  });

  it.each([
    ["min above max", { kcal: { min: 3000, max: 2000 } }],
    ["a negative bound", { protein: { min: -1 } }],
    ["a bound nobody reaches in a day", { kcal: { max: NUTRITION_TARGET_LIMIT + 1 } }],
    ["a bound that is not a number", { fat: { max: "80" } }],
    ["an unknown source", { kcal: { max: 2000 }, kcalSource: "ai" }],
  ])("refuses %s with one line, and the record stays in the store", (_label, data) => {
    const read = nutritionTargetsFromData(data);
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.error.split("\n")).toHaveLength(1);
    expect(findNutritionTargets([rec(data)]).status).toBe("invalid");
  });

  it("holds for generated limits", () => {
    const bound = fc.integer({ min: 0, max: NUTRITION_TARGET_LIMIT });
    const range = fc.tuple(bound, bound, fc.boolean(), fc.boolean()).map(([a, b, hasMin, hasMax]) => ({ ...(hasMin ? { min: Math.min(a, b) } : {}), ...(hasMax ? { max: Math.max(a, b) } : {}) }));
    fc.assert(
      fc.property(range, range, fc.constantFrom("declared", "derived"), (kcal, protein, kcalSource) => {
        const limits = { ...(Object.keys(kcal).length === 0 ? {} : { kcal }), ...(Object.keys(protein).length === 0 ? {} : { protein }) };
        const targets = { limits, kcalSource: limits.kcal === undefined ? null : kcalSource } as const;
        expect(nutritionTargetsFromData(json(nutritionTargetsToData(targets)))).toEqual({ ok: true, value: targets });
      }),
      { seed: 20261105 },
    );
  });

  it("finds the live record under the fixed id, and says missing otherwise", () => {
    expect(findNutritionTargets([])).toEqual({ status: "missing" });
    expect(findNutritionTargets([rec(null, NUTRITION_TARGETS_ID, true)])).toEqual({ status: "missing" });
    expect(findNutritionTargets([rec({ kcal: { max: 2000 } }, uuid(3))])).toEqual({ status: "missing" });
  });

  it("the reference kcal is the max, else the min, else the middle of both; none is null, not 0", () => {
    expect(kcalReference({})).toBeNull();
    expect(kcalReference({ kcal: { max: 2300 } })).toBe(2300);
    expect(kcalReference({ kcal: { min: 1800 } })).toBe(1800);
    expect(kcalReference({ kcal: { min: 2000, max: 2400 } })).toBe(2200);
  });

  it("is registered and reaches the gate of the store; another id is refused", () => {
    expect(Object.keys(NUTRITION_TARGETS_COLLECTION_SCHEMAS)).toEqual(["nutrition_targets"]);
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).toContain("nutrition_targets");
    expect(validateRecord(rec({ kcal: { max: 2000 } }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(rec({ kcal: { min: 3, max: 2 } }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
    expect(validateRecord(rec(null, NUTRITION_TARGETS_ID, true), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
  });
});
