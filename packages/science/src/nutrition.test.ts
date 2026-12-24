import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fuelPlan, microReferences, rehydration, retinolEquivalents, supplementDoses, type MicroPerson, type Result } from "./index";

const must = <T>(r: Result<T>): T => {
  if (r.status !== "ok") throw new Error(JSON.stringify(r.issues));
  return r.value;
};

/*
  SCI-NU-04, second path: the rows of EFSA's own «DRV Finder» data file for adults, copied from the download of 24/12/2026 (not from the module).
  key | kind | men | women
*/
const FINDER = `calcium PRI 950 950
iron PRI 11 16
magnesium AI 350 300
potassium AI 3500 3500
phosphorus AI 550 550
copper AI 1.6 1.3
iodine AI 150 150
selenium AI 70 70
vitaminA PRI 750 650
vitaminC PRI 110 95
vitaminD AI 15 15
vitaminE AI 13 11
vitaminK AI 70 70
vitaminB2 PRI 1.6 1.6
vitaminB6 PRI 1.7 1.6
folate PRI 330 330
vitaminB12 AI 4 4`;

const at = (sex: MicroPerson["sex"], minYears: number, maxYears = minYears) => new Map(must(microReferences({ sex, minYears, maxYears })).map((r) => [r.key as string, r]));

describe("SCI-NU-04 European reference values", () => {
  it("matches the DRV Finder, row by row, for both sexes at 30 years", () => {
    const men = at("male", 30);
    const women = at("female", 30);
    const rows = FINDER.split("\n").map((l) => l.split(" "));
    for (const [key = "", kind, m, w] of rows) {
      expect(men.get(key), key).toMatchObject({ kind, low: Number(m), high: Number(m), method: { id: "SCI-NU-04" } });
      expect(women.get(key), key).toMatchObject({ kind, low: Number(w), high: Number(w) });
    }
    expect(men.size).toBe(rows.length + 1);
  });
  it("gives a range, with the reason, where the app cannot know: zinc by phytate, iron by menopause, calcium around 25 years", () => {
    expect(at("male", 30).get("zinc")).toMatchObject({ kind: "PRI", low: 9.4, high: 16.3, rangeReason: "phytate" });
    expect(at("female", 30).get("zinc")).toMatchObject({ low: 7.5, high: 12.7 });
    expect(at("female", 39).get("iron")?.rangeReason).toBeUndefined();
    expect(at("female", 40).get("iron")).toMatchObject({ low: 11, high: 16, rangeReason: "menopause" });
    expect(at("male", 24).get("calcium")).toMatchObject({ low: 1000, high: 1000 });
    expect(at("male", 24, 25).get("calcium")).toMatchObject({ low: 950, high: 1000, rangeReason: "age" });
  });
  it("carries an upper level only where it holds for the whole intake", () => {
    const uppers = Object.fromEntries([...at("male", 30)].flatMap(([k, r]) => (r.upper === undefined ? [] : [[k, r.upper]])));
    expect(uppers).toEqual({ calcium: 2500, zinc: 25, copper: 5, iodine: 600, selenium: 255, vitaminD: 100, vitaminE: 300, vitaminB6: 12 });
  });
  it("refuses minors and a senseless age", () => {
    expect(microReferences({ sex: "male", minYears: 17, maxYears: 18 }).status).toBe("invalid");
    expect(microReferences({ sex: "male", minYears: 31, maxYears: 30 }).status).toBe("invalid");
    expect(microReferences({ sex: "male", minYears: Number.NaN, maxYears: 30 }).status).toBe("invalid");
  });
  it("retinol equivalents by hand on real USDA records: carrots 8285 and 3477 µg, egg 160 µg and 9 µg", () => {
    expect(retinolEquivalents(0, 8285, 3477)).toBeCloseTo(1670.583, 3);
    expect(retinolEquivalents(160, 0, 9)).toBe(160.75);
  });
});

const FUEL = { durationMin: 180, weightKg: 70, nextWithin4h: false };
const lohi = (r: { low: number; high: number } | null) => (r === null ? null : [r.low, r.high].map((x) => Number(x.toFixed(6))));

describe("SCI-NU-05 fueling", () => {
  it("three hours at 70 kg, by hand", () => {
    const p = must(fuelPlan({ ...FUEL, nextWithin4h: true }));
    expect(lohi(p.carbsBefore)).toEqual([70, 280]);
    expect(lohi(p.carbsPerHour)).toEqual([60, 90]);
    expect(lohi(p.carbsTotal)).toEqual([180, 270]);
    expect(p.mixedCarbs).toBe(true);
    expect(lohi(p.fluidPerHour)).toEqual([400, 800]);
    expect(lohi(p.sodiumPerHour)).toEqual([300, 600]);
    expect(lohi(p.proteinAfter)).toEqual([17.5, 28]);
    expect(lohi(p.carbsAfterPerHour)).toEqual([70, 84]);
  });
  it("changes only at the declared durations: 60, 90, 120 and 150 minutes", () => {
    const at60 = must(fuelPlan({ ...FUEL, durationMin: 60 }));
    expect([at60.carbsBefore, at60.carbsPerHour, at60.carbsTotal, at60.fluidPerHour, at60.sodiumPerHour, at60.carbsAfterPerHour]).toEqual([null, null, null, null, null, null]);
    expect(lohi(must(fuelPlan({ ...FUEL, durationMin: 90 })).carbsTotal)).toEqual([45, 90]);
    expect(must(fuelPlan({ ...FUEL, durationMin: 90 })).carbsBefore).toBeNull();
    expect(must(fuelPlan({ ...FUEL, durationMin: 120 })).sodiumPerHour).toBeNull();
    const at150 = must(fuelPlan({ ...FUEL, durationMin: 150 }));
    expect(lohi(at150.carbsPerHour)).toEqual([30, 60]);
    expect(at150.mixedCarbs).toBe(false);
  });
  it("the rate during the session does not depend on body weight and never passes 90 g/h", () => {
    fc.assert(
      fc.property(fc.integer({ min: 61, max: 1440 }), fc.integer({ min: 30, max: 200 }), (durationMin, weightKg) => {
        const p = must(fuelPlan({ durationMin, weightKg, nextWithin4h: false }));
        expect(p.carbsPerHour).toEqual(must(fuelPlan({ durationMin, weightKg: 70, nextWithin4h: false })).carbsPerHour);
        expect((p.carbsPerHour?.high ?? 0) <= 90).toBe(true);
      }),
    );
  });
  it("replaces 150 % of what was lost and refuses nonsense", () => {
    expect(must(rehydration(1.2))).toBeCloseTo(1800, 9);
    expect(must(rehydration(0))).toBe(0);
    expect(rehydration(-1).status).toBe("invalid");
    expect(fuelPlan({ ...FUEL, durationMin: 0 }).status).toBe("invalid");
    expect(fuelPlan({ ...FUEL, weightKg: 7 }).status).toBe("invalid");
  });
});

describe("SCI-NU-06 supplements", () => {
  it("doses at 70 kg, by hand", () => {
    const doses = Object.fromEntries(must(supplementDoses(70)).map((d) => [d.id, [...(lohi(d.dose) ?? []), d.dose.unit, d.per]]));
    expect(doses).toEqual({
      caffeine: [210, 420, "mg", "dose"],
      creatine: [3, 5, "g", "day"],
      nitrate: [310, 560, "mg", "dose"],
      "beta-alanine": [4.55, 4.55, "g", "day"],
      bicarbonate: [14, 28, "g", "dose"],
    });
    expect(supplementDoses(0).status).toBe("invalid");
  });
});
