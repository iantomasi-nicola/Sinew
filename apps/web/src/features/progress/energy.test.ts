import { addDays, createFood, createMealLogEntry, createQuantity, createWeighIn, type Food, type IsoDate, type MealLogEntry, type WeighIn } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { energyTarget, observedEnergy, restingEnergy } from "./energy";
import type { Profile } from "./profile";

const TODAY = "2026-10-28" as IsoDate;
const PROFILE: Profile = { sex: "male", birthDate: "1996-10-28" as IsoDate, heightCm: 178 };

let n = 0;
function weigh(day: IsoDate, weightKg: number): WeighIn {
  const made = createWeighIn({ id: `w${++n}`, day, weightKg, source: "manual" });
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

function food(id: string, kcalPer100: number | null): Food {
  const made = createFood({ id, name: id, basis: "g", per100: { kcal: kcalPer100 }, source: "user" });
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

function ate(day: IsoDate, foodId: string, grams: number): MealLogEntry {
  const q = createQuantity(grams, "g");
  if (!q.ok) throw new Error(q.error);
  const made = createMealLogEntry({ id: `m${++n}`, day, slot: "lunch", ref: { kind: "food", foodId, quantity: q.value } });
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

const FOODS = new Map([["rice", food("rice", 400)], ["mystery", food("mystery", null)]]);

describe("restingEnergy (SCI-EN-01)", () => {
  it("matches the registry vector for the reference profile: 72 kg, 1.78 m, 30 y, male -> 1881.963 kcal/d", () => {
    const weights = [weigh(addDays(TODAY, -2), 72), weigh(addDays(TODAY, -1), 72), weigh(TODAY, 72)];
    const r = restingEnergy(PROFILE, weights, TODAY);
    if (r.status !== "ok") throw new Error(r.status);
    // By hand: (49.94*72 + 2459.053*1.78 - 34.014*30 + 799.257 + 122.502) kJ = 7874.13334 kJ; / 4.184 = 1881.963 kcal.
    expect(r.rmr.value).toBeCloseTo(7874.13334 / 4.184, 6);
    expect(r.rmr.value).toBeCloseTo(1881.963, 3);
    expect(r.rmr).toMatchObject({ unit: "kcal/d", provenance: "derived", method: { id: "SCI-EN-01" } });
    expect(r.weightKg).toBe(72);
    expect(r.ageYears).toBe(30);
  });

  it("uses the 7-day mean weight, not the last reading", () => {
    const weights = [weigh(addDays(TODAY, -3), 71), weigh(addDays(TODAY, -1), 73), weigh(TODAY, 72)];
    const r = restingEnergy(PROFILE, weights, TODAY);
    if (r.status !== "ok") throw new Error(r.status);
    expect(r.weightKg).toBe(72);
  });

  it("says which input is missing instead of guessing", () => {
    expect(restingEnergy(null, [weigh(TODAY, 72)], TODAY).status).toBe("no-profile");
    expect(restingEnergy(PROFILE, [weigh(addDays(TODAY, -8), 72)], TODAY).status).toBe("no-weight");
    expect(restingEnergy({ ...PROFILE, birthDate: "2030-01-01" as IsoDate }, [weigh(TODAY, 72)], TODAY).status).toBe("no-age");
  });

  it("flags an age outside the derivation population of 18-35 years", () => {
    const r = restingEnergy({ ...PROFILE, birthDate: "1980-10-28" as IsoDate }, [weigh(TODAY, 72)], TODAY);
    if (r.status !== "ok") throw new Error(r.status);
    expect(r.ageYears).toBe(46);
    expect(r.rmr.extrapolated).toBe(true);
  });

  it("lets the science package refuse a profile it cannot use (an adult age is required)", () => {
    const r = restingEnergy({ ...PROFILE, birthDate: "2015-10-28" as IsoDate }, [weigh(TODAY, 50)], TODAY);
    expect(r.status).toBe("invalid");
  });
});

describe("observedEnergy (SCI-EN-06, intake-balance identity)", () => {
  // 14 days ending today: weight 72 - 0.05 kg per day exactly, 2800 kcal eaten every day.
  const start = addDays(TODAY, -13);
  const weights = Array.from({ length: 14 }, (_, i) => weigh(addDays(start, i), 72 - 0.05 * i));
  const meals = Array.from({ length: 14 }, (_, i) => ate(addDays(start, i), "rice", 700));

  it("falls back from 28 to 14 days and gives TDEE = 2800 + 5628.585 * 0.05 = 3081.429 kcal/d", () => {
    const o = observedEnergy(weights, meals, FOODS, new Map(), TODAY);
    if (o.status !== "ok") throw new Error(o.status);
    // rho = (0.5 * 39.5 + 0.5 * 7.6) MJ/kg = 23.55 MJ/kg = 23550 / 4.184 = 5628.585 kcal/kg; slope -0.05 kg/d.
    expect(o.tdee.value).toBeCloseTo(2800 + (23550 / 4.184) * 0.05, 6);
    expect(o.tdee.value).toBeCloseTo(3081.429, 3);
    expect(o.slope.value).toBeCloseTo(-0.05, 9);
    expect(o.tdee).toMatchObject({ provenance: "derived", method: { id: "SCI-EN-06" } });
    expect(o.counts).toMatchObject({ windowDays: 14, weighIns: 14, diaryDays: 14 });
    expect(o.meanIntakeKcal).toBeCloseTo(2800, 9);
  });

  it("does not calibrate with fewer than 10 weigh-ins and reports the counts that are missing", () => {
    const o = observedEnergy(weights.slice(0, 6), meals, FOODS, new Map(), TODAY);
    if (o.status !== "insufficient") throw new Error(o.status);
    expect(o.counts).toEqual({ windowDays: 14, weighIns: 6, diaryDays: 14, needWeighIns: 10, needDiaryDays: 12 });
  });

  it("needs 80% of the days with a diary: 12 of 14", () => {
    const eleven = observedEnergy(weights, meals.slice(0, 11), FOODS, new Map(), TODAY);
    expect(eleven.status).toBe("insufficient");
    const twelve = observedEnergy(weights, meals.slice(0, 12), FOODS, new Map(), TODAY);
    expect(twelve.status).toBe("ok");
  });

  it("does not count a day whose foods lack their energy: a lower bound would bias the balance", () => {
    const partial = [...meals.slice(0, 11), ate(addDays(start, 11), "mystery", 100), ate(addDays(start, 12), "rice", 700), ate(addDays(start, 13), "rice", 700)];
    const o = observedEnergy(weights, partial, FOODS, new Map(), TODAY);
    // 14 days logged, one of them incomplete -> 13 complete days, still enough; the mean is of complete days only.
    if (o.status !== "ok") throw new Error(o.status);
    expect(o.counts.diaryDays).toBe(13);
    expect(o.meanIntakeKcal).toBeCloseTo(2800, 9);
  });

  it("calibrates without the weigh-ins marked out of protocol (SCI-BC-02, SNW-314)", () => {
    const flagged = weights.map((w, i) => (i < 5 ? { ...w, outOfProtocol: true as const } : w));
    const o = observedEnergy(flagged, meals, FOODS, new Map(), TODAY);
    if (o.status !== "insufficient") throw new Error(o.status);
    expect(o.counts.weighIns).toBe(weights.length - 5);
  });

  it("is insufficient, not zero, with no diary at all", () => {
    const o = observedEnergy(weights, [], FOODS, new Map(), TODAY);
    if (o.status !== "insufficient") throw new Error(o.status);
    expect(o.counts.diaryDays).toBe(0);
  });

  it("leaves out a day whose meal points to a food that is gone, instead of failing the whole balance (SNW-316)", () => {
    const o = observedEnergy(weights, [...meals, ate(TODAY, "gone", 100)], FOODS, new Map(), TODAY);
    if (o.status !== "ok") throw new Error(o.status);
    expect(o.counts.diaryDays).toBe(13);
    expect(o.meanIntakeKcal).toBeCloseTo(2800, 9);
  });
});

describe("energyTarget", () => {
  const start = addDays(TODAY, -13);
  const weights = Array.from({ length: 14 }, (_, i) => weigh(addDays(start, i), 72 - 0.05 * i));
  const meals = Array.from({ length: 14 }, (_, i) => ate(addDays(start, i), "rice", 700));
  const observed = observedEnergy(weights, meals, FOODS, new Map(), TODAY);

  it("adds the person's own distance to the observed need: 3081.429 - 400 = 2681.429", () => {
    const t = energyTarget(observed, { ...PROFILE, energyOffsetKcal: -400 });
    if (t.status !== "ok") throw new Error(t.status);
    expect(t.kcalPerDay).toBeCloseTo(3081.429 - 400, 3);
    expect(t.offsetKcal).toBe(-400);
  });

  it("has no target without a chosen distance, nor without an observed need", () => {
    expect(energyTarget(observed, PROFILE).status).toBe("no-goal");
    expect(energyTarget(observed, null).status).toBe("no-goal");
    expect(energyTarget(observedEnergy([], [], FOODS, new Map(), TODAY), { ...PROFILE, energyOffsetKcal: 0 }).status).toBe("no-tdee");
  });

  it("treats a chosen distance of zero as a choice (maintenance), not as missing", () => {
    const t = energyTarget(observed, { ...PROFILE, energyOffsetKcal: 0 });
    expect(t.status).toBe("ok");
  });
});
