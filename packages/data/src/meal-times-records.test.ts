import { describe, expect, it } from "vitest";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
import { findMealTimes, MEAL_TIMES_COLLECTION, MEAL_TIMES_ID, mealTimesFromData, mealTimesToData } from "./supplement-records";
import { validateRecord, type StoredRecord } from "./record";
import { stamp } from "./test-support/fixtures";

// Synthetic data only.
const rec = (data: unknown, deleted = false): StoredRecord => ({ collection: MEAL_TIMES_COLLECTION, id: MEAL_TIMES_ID, data: data as StoredRecord["data"], hlc: stamp(1), deleted });
const TIMES = { b: "06:45", l: "13:15", d: "20:00", bed: "23:30" };

describe("meal_times: the person's usual times of the day (SNW-1101)", () => {
  it("round trips", () => {
    expect(mealTimesFromData(JSON.parse(JSON.stringify(mealTimesToData(TIMES))))).toEqual({ ok: true, value: TIMES });
  });
  it("refuses a time that is not HH:MM, an unordered day and a missing field, with a one-line reason", () => {
    expect(mealTimesFromData({ ...TIMES, l: "1pm" }).ok).toBe(false);
    expect(mealTimesFromData({ ...TIMES, b: "21:00" }).ok).toBe(false);
    expect(mealTimesFromData({ b: "07:00", l: "12:00", d: "19:00" }).ok).toBe(false);
    expect(mealTimesFromData("07:00").ok).toBe(false);
  });
  it("finds the live record under the fixed id: none is `missing` (the defaults apply), a refused one is `invalid` and stays in the store", () => {
    expect(findMealTimes([])).toEqual({ status: "missing" });
    expect(findMealTimes([rec(TIMES, true)])).toEqual({ status: "missing" });
    expect(findMealTimes([rec(TIMES)])).toEqual({ status: "ok", times: TIMES });
    expect(findMealTimes([rec({ ...TIMES, d: "x" })]).status).toBe("invalid");
  });
  it("is a collection the stores validate", () => {
    expect(validateRecord(rec(TIMES), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(rec({ ...TIMES, l: "99:99" }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
  });
});
