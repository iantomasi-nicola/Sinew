import { describe, expect, it } from "vitest";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
import { findMealTimes, MEAL_TIMES_COLLECTION, MEAL_TIMES_ID, mealTimesFromData, mealTimesToData, supplementFromData, supplementToData } from "./supplement-records";
import { validateRecord, type StoredRecord } from "./record";
import { stamp } from "./test-support/fixtures";

// Synthetic data only.
const must = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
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

describe("supplements: the day the stock was counted (SNW-1173)", () => {
  it("round trips, refuses a day that is not real and a count day without a stock", () => {
    const base = { id: "5e1f0000-0000-4000-8000-0000000000aa", name: "Omega 3", times: ["08:00"], stock: 30 };
    const read = supplementFromData(JSON.parse(JSON.stringify(supplementToData(must(supplementFromData({ ...base, stockCountedOn: "2026-11-10" }))))));
    expect(read).toMatchObject({ ok: true, value: { stock: 30, stockCountedOn: "2026-11-10" } });
    expect(supplementFromData({ ...base, stockCountedOn: "2026-13-40" }).ok).toBe(false);
    const noStock = { id: base.id, name: base.name, times: base.times };
    expect(supplementFromData({ ...noStock, stockCountedOn: "2026-11-10" }).ok).toBe(false);
    // A record written before the field existed still reads.
    expect(supplementFromData(base)).toMatchObject({ ok: true });
  });
});
