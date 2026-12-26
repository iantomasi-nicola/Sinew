import { describe, expect, it } from "vitest";
import { FOOD_MARKS_COLLECTION, FOOD_MARKS_COLLECTION_SCHEMAS, foodMarkFromData, foodMarkToData, marksFromRecords } from "./food-marks-records";
import { validateRecord, type StoredRecord } from "./record";
import { stamp } from "./test-support/fixtures";

// Synthetic data only.
const FOOD = "11111111-1111-4111-8111-111111111111";
const RECIPE = "22222222-2222-4222-8222-222222222222";
const rec = (id: string, data: unknown, deleted = false): StoredRecord => ({ collection: FOOD_MARKS_COLLECTION, id, data: data as StoredRecord["data"], hlc: stamp(1), deleted });

describe("food_marks: favourite and excluded foods and recipes", () => {
  it("round trips a mark", () => {
    const mark = { kind: "food", mark: "favourite" } as const;
    expect(foodMarkFromData(JSON.parse(JSON.stringify(foodMarkToData(mark))))).toEqual({ ok: true, value: mark });
  });
  it("refuses an unknown kind or mark with a reason", () => {
    expect(foodMarkFromData({ kind: "meal", mark: "favourite" }).ok).toBe(false);
    expect(foodMarkFromData({ kind: "food", mark: "loved" }).ok).toBe(false);
    expect(foodMarkFromData({}).ok).toBe(false);
  });
  it("the schema guards the record", () => {
    expect(validateRecord(rec(FOOD, { kind: "food", mark: "excluded" }), FOOD_MARKS_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(rec(FOOD, { kind: "food", mark: "x" }), FOOD_MARKS_COLLECTION_SCHEMAS).ok).toBe(false);
  });
  it("splits the live records into the four sets, ignoring deleted and invalid ones", () => {
    const sets = marksFromRecords([
      rec(FOOD, { kind: "food", mark: "favourite" }),
      rec(RECIPE, { kind: "recipe", mark: "excluded" }),
      rec("33333333-3333-4333-8333-333333333333", { kind: "food", mark: "excluded" }, true),
      rec("44444444-4444-4444-8444-444444444444", { nope: 1 }),
    ]);
    expect([...sets.favouriteFoods]).toEqual([FOOD]);
    expect([...sets.excludedRecipes]).toEqual([RECIPE]);
    expect(sets.excludedFoods.size + sets.favouriteRecipes.size).toBe(0);
  });
});
