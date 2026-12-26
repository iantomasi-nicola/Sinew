import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { proteinTarget } from "./index";

/*
  SCI-NU-01, second path: the registry's vector is 72 kg -> 115.2 g/d (1.6 g/kg). Here the grams come from integer arithmetic on
  hundredths of a gram per kg (160, 140, 200), not from the module's decimal constants.
*/
const viaCentigrams = (kg: number, centigramsPerKg: number): number => (Math.round(kg * 1000) * centigramsPerKg) / 100_000;

describe("proteinTarget (SCI-NU-01)", () => {
  it("is 1.6 g/kg/d with the interval 1.4-2.0: 72 kg -> 115.2 g/d (100.8-144)", () => {
    const r = proteinTarget({ weightKg: 72, inCalorieDeficit: false });
    if (r.status !== "ok" || r.value.status !== "shown") throw new Error(JSON.stringify(r));
    expect(r.value.perDay.value).toBeCloseTo(115.2, 9);
    expect(r.value.perDay.provenance).toBe("derived");
    expect(r.value.perDay.method).toEqual({ id: "SCI-NU-01", version: 1 });
    expect(r.value.interval.low).toBeCloseTo(100.8, 9);
    expect(r.value.interval.high).toBeCloseTo(144, 9);
    expect(r.value.perDay.uncertainty).toEqual({ kind: "range", low: r.value.interval.low, high: r.value.interval.high });
  });

  it("shows no number in a calorie deficit: the rule is not decided there", () => {
    const r = proteinTarget({ weightKg: 72, inCalorieDeficit: true });
    expect(r).toEqual({ status: "ok", value: { status: "withheld", reason: "calorie-deficit" } });
  });

  it("refuses a weight that is not a weight, and never turns it into zero", () => {
    for (const weightKg of [0, -3, Number.NaN, Infinity, 1000]) expect(proteinTarget({ weightKg, inCalorieDeficit: false }).status).toBe("invalid");
  });

  it("agrees with the integer path for any weight", () => {
    fc.assert(
      fc.property(fc.integer({ min: 300, max: 2500 }), (tenths) => {
        const kg = tenths / 10;
        const r = proteinTarget({ weightKg: kg, inCalorieDeficit: false });
        if (r.status !== "ok" || r.value.status !== "shown") return false;
        const close = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;
        return close(r.value.perDay.value, viaCentigrams(kg, 160)) && close(r.value.interval.low, viaCentigrams(kg, 140)) && close(r.value.interval.high, viaCentigrams(kg, 200));
      }),
    );
  });
});
