import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  eat,
  energyBalanceTdee,
  energyDensityKcalPerKg,
  energyEquivalentKg,
  neatFromSteps,
  observedTdee,
  rmrFromFfm,
  rmrFromWeight,
  tdeeFactorial,
  tef,
  type Quantity,
  type Result,
} from "./index";
import { exactOls, Fraction, relativeError } from "./test-support/exact";

const F = Fraction.of;
const KCAL = F("4.184");
const TOL = 1e-9;

/** Unwraps an ok result; fails the test with the issues otherwise. */
function val<T>(r: Result<T>): T {
  if (r.status !== "ok") throw new Error(`expected ok, got ${JSON.stringify(r.issues)}`);
  return r.value;
}
const num = (r: Result<Quantity<string>>): number => val(r).value;
const issueCodes = (r: Result<unknown>): string[] => (r.status === "invalid" ? r.issues.map((i) => i.code) : []);

// Synthetic reference profile of the registry: male, 30 y, 178 cm, 72 kg.
const profile = { sex: "male", weightKg: 72, heightM: 1.78, ageYears: 30 } as const;
const RMR_VECTOR = 1881.963;

describe("SCI-EN-01 rmrFromWeight", () => {
  it("matches the registry vector and carries unit, provenance and method", () => {
    const q = val(rmrFromWeight(profile));
    expect(q.value).toBeCloseTo(RMR_VECTOR, 3);
    expect(q).toMatchObject({ unit: "kcal/d", provenance: "derived", method: { id: "SCI-EN-01", version: 1 } });
    expect(q.extrapolated).toBeUndefined();
  });

  it("agrees with the direct float form and the exact rational form", () => {
    for (const [sex, w, h, a] of [["male", "72", "1.78", "30"], ["female", "58.5", "1.65", "24"], ["male", "95", "1.92", "35"]] as const) {
      const kj = 49.94 * +w + 2459.053 * +h - 34.014 * +a + (sex === "male" ? 799.257 : 0) + 122.502;
      const exact = F("49.94").mul(F(w))
        .add(F("2459.053").mul(F(h)))
        .sub(F("34.014").mul(F(a)))
        .add(sex === "male" ? F("799.257") : F(0))
        .add(F("122.502"))
        .div(KCAL)
        .toNumber();
      const actual = num(rmrFromWeight({ sex, weightKg: +w, heightM: +h, ageYears: +a }));
      expect(relativeError(actual, kj / 4.184)).toBeLessThan(TOL);
      expect(relativeError(actual, exact)).toBeLessThan(TOL);
    }
  });

  it("flags an age outside the derivation population (18-35) as an extrapolation", () => {
    expect(val(rmrFromWeight({ ...profile, ageYears: 18 })).extrapolated).toBeUndefined();
    expect(val(rmrFromWeight({ ...profile, ageYears: 35 })).extrapolated).toBeUndefined();
    expect(val(rmrFromWeight({ ...profile, ageYears: 36 })).extrapolated).toBe(true);
    expect(val(rmrFromWeight({ ...profile, ageYears: 60 })).extrapolated).toBe(true);
  });

  it("refuses centimetres as metres, bad ranges, NaN, negatives and null, never returning a number", () => {
    expect(issueCodes(rmrFromWeight({ ...profile, heightM: 178 }))).toEqual(["unit_suspect"]);
    expect(issueCodes(rmrFromWeight({ ...profile, heightM: 0.5 }))).toEqual(["out_of_range"]);
    expect(issueCodes(rmrFromWeight({ ...profile, ageYears: 12 }))).toEqual(["out_of_range"]);
    expect(issueCodes(rmrFromWeight({ ...profile, weightKg: -72 }))).toEqual(["out_of_range"]);
    expect(issueCodes(rmrFromWeight({ ...profile, weightKg: 720 }))).toEqual(["out_of_range"]);
    expect(issueCodes(rmrFromWeight({ ...profile, weightKg: Number.NaN }))).toEqual(["not_finite"]);
    expect(issueCodes(rmrFromWeight({ ...profile, ageYears: null as unknown as number }))).toEqual(["not_finite"]);
    expect(issueCodes(rmrFromWeight({ ...profile, sex: "x" as "male" }))).toEqual(["out_of_range"]);
  });

  it("reports every problem at once", () => {
    const r = rmrFromWeight({ sex: "male", weightKg: -1, heightM: 178, ageYears: Number.NaN });
    expect(r.status === "invalid" && r.issues.map((i) => i.field)).toEqual(["weightKg", "heightM", "ageYears"]);
  });

  it("property: RMR grows with weight", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("male", "female"),
        fc.double({ min: 30, max: 299, noNaN: true }),
        fc.double({ min: 0.01, max: 100, noNaN: true }),
        fc.double({ min: 1, max: 2.5, noNaN: true }),
        fc.integer({ min: 18, max: 100 }),
        (sex, w, dw, heightM, ageYears) => {
          const w2 = Math.min(300, w + dw);
          fc.pre(w2 > w);
          return num(rmrFromWeight({ sex, weightKg: w2, heightM, ageYears })) > num(rmrFromWeight({ sex, weightKg: w, heightM, ageYears }));
        },
      ),
    );
  });
});

describe("SCI-EN-02 rmrFromFfm", () => {
  it("matches the registry vector (FFM 61 kg) and the exact form", () => {
    const q = val(rmrFromFfm({ ffmKg: 61 }));
    expect(q.value).toBeCloseTo(1873.268, 3);
    expect(q).toMatchObject({ unit: "kcal/d", provenance: "derived", method: { id: "SCI-EN-02", version: 1 } });
    for (const ffm of ["61", "48.25", "82.7"]) {
      const exact = F("95.272").mul(F(ffm)).add(F("2026.161")).div(KCAL).toNumber();
      const direct = (95.272 * +ffm + 2026.161) / 4.184;
      expect(relativeError(num(rmrFromFfm({ ffmKg: +ffm })), exact)).toBeLessThan(TOL);
      expect(relativeError(num(rmrFromFfm({ ffmKg: +ffm })), direct)).toBeLessThan(TOL);
    }
  });

  it("refuses an implausible FFM", () => {
    expect(issueCodes(rmrFromFfm({ ffmKg: 0 }))).toEqual(["out_of_range"]);
    expect(issueCodes(rmrFromFfm({ ffmKg: Number.NaN }))).toEqual(["not_finite"]);
  });
});

describe("SCI-EN-03 tef", () => {
  it("is 10% of the recorded intake with a 5-15% band (vector: 2800 -> 280)", () => {
    const q = val(tef({ intakeKcal: 2800, tdeeKcal: null }));
    expect(q.value).toBeCloseTo(280, 9);
    expect(q).toMatchObject({ unit: "kcal/d", provenance: "estimated", method: { id: "SCI-EN-03", version: 1 } });
    expect(q.uncertainty).toEqual({ kind: "range", low: 140, high: 420 });
  });

  it("agrees with the exact form", () => {
    expect(relativeError(num(tef({ intakeKcal: 2437.3, tdeeKcal: null })), F("0.1").mul(F("2437.3")).toNumber())).toBeLessThan(TOL);
  });

  it("null is not 0: an unrecorded day falls back to 10% of TDEE, a recorded 0 gives 0", () => {
    expect(num(tef({ intakeKcal: null, tdeeKcal: 3000 }))).toBeCloseTo(300, 9);
    expect(num(tef({ intakeKcal: 0, tdeeKcal: 3000 }))).toBe(0);
    expect(issueCodes(tef({ intakeKcal: null, tdeeKcal: null }))).toEqual(["not_finite"]);
  });

  it("refuses negative or non-finite values", () => {
    expect(issueCodes(tef({ intakeKcal: -1, tdeeKcal: null }))).toEqual(["out_of_range"]);
    expect(issueCodes(tef({ intakeKcal: Number.NaN, tdeeKcal: null }))).toEqual(["not_finite"]);
    expect(issueCodes(tef({ intakeKcal: null, tdeeKcal: 0 }))).toEqual(["out_of_range"]);
  });
});

describe("SCI-EN-04 eat", () => {
  const input = { met: 9.8, weightKg: 72, durationMin: 60, rmrKcalPerDay: RMR_VECTOR } as const;

  it("matches the registry vector: gross 705.6, net 627.185 kcal", () => {
    const r = val(eat(input));
    expect(r.gross.value).toBeCloseTo(705.6, 6);
    expect(r.net.value).toBeCloseTo(627.185, 3);
    expect(r.gross).toMatchObject({ unit: "kcal", provenance: "estimated", method: { id: "SCI-EN-04", version: 1 } });
    expect(r.net.method.id).toBe("SCI-EN-04");
  });

  it("agrees with the direct float and exact forms", () => {
    for (const [met, w, min, rmr] of [["9.8", "72", "60", "1881.963"], ["4.3", "81.4", "47", "2010.5"], ["12.3", "65", "125", "1700"]] as const) {
      const hours = +min / 60;
      const gross = +met * +w * hours;
      const net = gross - (+rmr / 24) * hours;
      const h = F(min).div(F("60"));
      const exactGross = F(met).mul(F(w)).mul(h);
      const exactNet = exactGross.sub(F(rmr).div(F("24")).mul(h));
      const r = val(eat({ met: +met, weightKg: +w, durationMin: +min, rmrKcalPerDay: +rmr }));
      expect(relativeError(r.gross.value, gross)).toBeLessThan(TOL);
      expect(relativeError(r.net.value, net)).toBeLessThan(TOL);
      expect(relativeError(r.gross.value, exactGross.toNumber())).toBeLessThan(TOL);
      expect(relativeError(r.net.value, exactNet.toNumber())).toBeLessThan(TOL);
    }
  });

  it("zero duration gives zero; a MET below the individual resting rate gives a negative net (literal registry)", () => {
    expect(val(eat({ ...input, durationMin: 0 })).net.value).toBe(0);
    // RMR/24 = 78.4 kcal/h > 1.0 MET * 72 kg: the registry formula is applied as written, not clamped.
    expect(val(eat({ ...input, met: 1 })).net.value).toBeLessThan(0);
  });

  it("refuses non-positive MET, negative duration, NaN", () => {
    expect(issueCodes(eat({ ...input, met: 0 }))).toEqual(["out_of_range"]);
    expect(issueCodes(eat({ ...input, durationMin: -5 }))).toEqual(["out_of_range"]);
    expect(issueCodes(eat({ ...input, weightKg: Number.NaN }))).toEqual(["not_finite"]);
    expect(issueCodes(eat({ ...input, rmrKcalPerDay: 0 }))).toEqual(["out_of_range"]);
  });
});

describe("SCI-EN-05 neatFromSteps", () => {
  const input = { steps: 10000, weightKg: 72, rmrKcalPerDay: RMR_VECTOR } as const;

  it("matches the registry vector: gross 360, net 229.308 kcal, low confidence", () => {
    const r = val(neatFromSteps(input));
    expect(r.gross.value).toBeCloseTo(360, 9);
    expect(r.net.value).toBeCloseTo(229.308, 3);
    expect(r.gross).toMatchObject({ unit: "kcal", provenance: "estimated", confidence: "low", method: { id: "SCI-EN-05", version: 1 } });
  });

  it("agrees with the direct float and exact forms", () => {
    for (const [steps, w, rmr] of [["10000", "72", "1881.963"], ["6543", "88.4", "2050"], ["23100", "61", "1650.25"]] as const) {
      const min = +steps / 100;
      const gross = (3 * +w * min) / 60;
      const net = gross - (+rmr / 1440) * min;
      const m = F(steps).div(F("100"));
      const exactGross = F("3").mul(F(w)).mul(m).div(F("60"));
      const exactNet = exactGross.sub(F(rmr).div(F("1440")).mul(m));
      const r = val(neatFromSteps({ steps: +steps, weightKg: +w, rmrKcalPerDay: +rmr }));
      expect(relativeError(r.gross.value, gross)).toBeLessThan(TOL);
      expect(relativeError(r.net.value, net)).toBeLessThan(TOL);
      expect(relativeError(r.gross.value, exactGross.toNumber())).toBeLessThan(TOL);
      expect(relativeError(r.net.value, exactNet.toNumber())).toBeLessThan(TOL);
    }
  });

  it("removes steps already inside counted exercise, given as steps or as duration x 100 steps/min", () => {
    const plain = val(neatFromSteps({ ...input, steps: 7000 }));
    const bySteps = val(neatFromSteps({ ...input, excluded: { kind: "steps", steps: 3000 } }));
    const byMinutes = val(neatFromSteps({ ...input, excluded: { kind: "minutes", minutes: 30 } }));
    expect(bySteps.gross.value).toBeCloseTo(plain.gross.value, 9);
    expect(byMinutes.net.value).toBeCloseTo(plain.net.value, 9);
  });

  it("clamps to zero when the exclusion exceeds the steps and refuses invalid exclusions", () => {
    expect(val(neatFromSteps({ ...input, steps: 1000, excluded: { kind: "steps", steps: 5000 } })).gross.value).toBe(0);
    expect(issueCodes(neatFromSteps({ ...input, excluded: { kind: "minutes", minutes: -1 } }))).toEqual(["out_of_range"]);
  });

  it("zero steps is a real zero, NaN or negative steps are refused", () => {
    expect(val(neatFromSteps({ ...input, steps: 0 })).gross.value).toBe(0);
    expect(issueCodes(neatFromSteps({ ...input, steps: -1 }))).toEqual(["out_of_range"]);
    expect(issueCodes(neatFromSteps({ ...input, steps: Number.NaN }))).toEqual(["not_finite"]);
  });
});

describe("SCI-EN-06 tdeeFactorial", () => {
  it("sums RMR + TEF + NEAT net + EAT net for a recorded day", () => {
    const r = val(tdeeFactorial({ rmrKcalPerDay: RMR_VECTOR, neatNetKcal: 229.308, eatNetKcal: 627.185, intakeKcal: 2800 }));
    expect(r.tdee.value).toBeCloseTo(RMR_VECTOR + 280 + 229.308 + 627.185, 9);
    expect(r.tdee).toMatchObject({ unit: "kcal/d", provenance: "derived", method: { id: "SCI-EN-06", version: 1 } });
    expect(r.tef.value).toBeCloseTo(280, 9);
  });

  it("unrecorded day (null, not 0): TEF = 10% of TDEE solved in closed form, and the equation holds exactly", () => {
    const r = val(tdeeFactorial({ rmrKcalPerDay: 1900, neatNetKcal: 200, eatNetKcal: 500, intakeKcal: null }));
    const exact = F("1900").add(F("200")).add(F("500")).div(F("0.9")).toNumber();
    expect(relativeError(r.tdee.value, exact)).toBeLessThan(TOL);
    expect(relativeError(r.tef.value, 0.1 * r.tdee.value)).toBeLessThan(TOL);
    expect(relativeError(r.tdee.value, 1900 + 200 + 500 + r.tef.value)).toBeLessThan(TOL);
    const zero = val(tdeeFactorial({ rmrKcalPerDay: 1900, neatNetKcal: 200, eatNetKcal: 500, intakeKcal: 0 }));
    expect(zero.tdee.value).toBe(2600);
  });

  it("refuses invalid components", () => {
    const base = { rmrKcalPerDay: 1900, neatNetKcal: 200, eatNetKcal: 500, intakeKcal: 2800 };
    expect(issueCodes(tdeeFactorial({ ...base, rmrKcalPerDay: -1 }))).toEqual(["out_of_range"]);
    expect(issueCodes(tdeeFactorial({ ...base, neatNetKcal: Number.NaN }))).toEqual(["not_finite"]);
    expect(issueCodes(tdeeFactorial({ ...base, intakeKcal: -5 }))).toEqual(["out_of_range"]);
  });
});

describe("SCI-EN-06 energy density and energy balance", () => {
  it("rho matches the registry vectors for f = 0.5, 0.3, 0.7", () => {
    expect(energyDensityKcalPerKg(0.5)).toBeCloseTo(5628.585, 3);
    expect(energyDensityKcalPerKg(0.3)).toBeCloseTo(4103.728, 3);
    expect(energyDensityKcalPerKg(0.7)).toBeCloseTo(7153.442, 3);
  });

  it("rho agrees with the exact form", () => {
    for (const f of ["0", "0.3", "0.5", "0.62", "1"]) {
      const mj = F(f).mul(F("39.5")).add(F("1").sub(F(f)).mul(F("7.6")));
      expect(relativeError(energyDensityKcalPerKg(+f), mj.mul(F("1000")).div(KCAL).toNumber())).toBeLessThan(TOL);
    }
  });

  it("matches the registry vector: EI 2800, slope -0.05 -> 3081.429 kcal/d", () => {
    const q = val(energyBalanceTdee({ meanIntakeKcal: 2800, slopeKgPerDay: -0.05, slopeSigmaKgPerDay: 0 }));
    expect(q.value).toBeCloseTo(3081.429, 3);
    expect(q).toMatchObject({ unit: "kcal/d", provenance: "derived", method: { id: "SCI-EN-06", version: 1 } });
  });

  it("agrees with the direct float and exact forms, including sigma", () => {
    for (const [ei, slope, ss, f] of [["2800", "-0.05", "0.004", "0.5"], ["3150", "0.021", "0.0125", "0.3"], ["2500", "0", "0.01", "0.7"]] as const) {
      const rho = (+f * 39.5 + (1 - +f) * 7.6) * 1000 / 4.184;
      const direct = +ei - rho * +slope;
      const sigmaRho = ((0.7 * 39.5 + 0.3 * 7.6) - (0.3 * 39.5 + 0.7 * 7.6)) * 1000 / 4.184 / 2;
      const directSigma = Math.sqrt((rho * +ss) ** 2 + (+slope * sigmaRho) ** 2);
      const exactRho = F(f).mul(F("39.5")).add(F("1").sub(F(f)).mul(F("7.6"))).mul(F("1000")).div(KCAL);
      const exact = F(ei).sub(exactRho.mul(F(slope))).toNumber();
      const q = val(energyBalanceTdee({ meanIntakeKcal: +ei, slopeKgPerDay: +slope, slopeSigmaKgPerDay: +ss, fatFraction: +f }));
      expect(relativeError(q.value, direct)).toBeLessThan(TOL);
      expect(relativeError(q.value, exact)).toBeLessThan(TOL);
      const sigma = q.uncertainty?.kind === "sigma" ? q.uncertainty.sigma : Number.NaN;
      expect(relativeError(sigma, directSigma)).toBeLessThan(TOL);
    }
  });

  it("registry ambiguity: sigma_rho is taken as the half-width of rho over f 0.3-0.7 (1524.857 kcal/kg)", () => {
    const q = val(energyBalanceTdee({ meanIntakeKcal: 2800, slopeKgPerDay: -0.05, slopeSigmaKgPerDay: 0 }));
    expect(q.uncertainty).toEqual({ kind: "sigma", sigma: expect.closeTo(0.05 * 1524.857, 2) });
  });

  it("refuses invalid inputs; zero intake is not accepted as a diary mean", () => {
    const base = { meanIntakeKcal: 2800, slopeKgPerDay: -0.05, slopeSigmaKgPerDay: 0.01 };
    expect(issueCodes(energyBalanceTdee({ ...base, meanIntakeKcal: 0 }))).toEqual(["out_of_range"]);
    expect(issueCodes(energyBalanceTdee({ ...base, slopeKgPerDay: 5 }))).toEqual(["out_of_range"]);
    expect(issueCodes(energyBalanceTdee({ ...base, slopeSigmaKgPerDay: -1 }))).toEqual(["out_of_range"]);
    expect(issueCodes(energyBalanceTdee({ ...base, fatFraction: 1.5 }))).toEqual(["out_of_range"]);
    expect(issueCodes(energyBalanceTdee({ ...base, slopeKgPerDay: Number.NaN }))).toEqual(["not_finite"]);
  });

  it("property: at equal intake, more weight loss means a higher observed TDEE", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 1000, max: 6000, noNaN: true }),
        fc.double({ min: -0.4, max: 0.4, noNaN: true }),
        fc.double({ min: 0.001, max: 0.1, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (ei, slope, drop, f) => {
          const at = (s: number): number =>
            num(energyBalanceTdee({ meanIntakeKcal: ei, slopeKgPerDay: s, slopeSigmaKgPerDay: 0, fatFraction: f }));
          return at(slope - drop) > at(slope);
        },
      ),
    );
  });
});

describe("SCI-EN-06 observedTdee (window)", () => {
  const linear = (days: number[], start: number, slope: number) => days.map((day) => ({ day, kg: Number((start + slope * day).toFixed(4)) }));
  const days28 = Array.from({ length: 28 }, (_, i) => i);

  it("recovers the registry vector from noise-free weigh-ins (slope -0.05 kg/d)", () => {
    const r = val(observedTdee({ windowDays: 28, weighIns: linear(days28, 80, -0.05), diaryDays: 26, meanIntakeKcal: 2800 }));
    expect(r.tdee.value).toBeCloseTo(3081.429, 2);
    expect(r.slope.value).toBeCloseTo(-0.05, 9);
    expect(r.slope).toMatchObject({ unit: "kg/d", provenance: "derived" });
    expect(r.tdee.uncertainty?.kind).toBe("sigma");
  });

  it("slope and its standard error agree with exact rational least squares", () => {
    const weighIns = days28.filter((d) => d % 2 === 0).map((day, i) => ({ day, kg: 80 - 0.04 * day + (i % 3) * 0.15 }));
    const rounded = weighIns.map((w) => ({ day: w.day, kg: Number(w.kg.toFixed(3)) }));
    const exact = exactOls(rounded.map((w) => w.day), rounded.map((w) => w.kg));
    const exactSigma = Math.sqrt(exact.ssr.div(F(String(rounded.length - 2))).div(exact.sxx).toNumber());
    const r = val(observedTdee({ windowDays: 28, weighIns: rounded, diaryDays: 24, meanIntakeKcal: 2900 }));
    expect(relativeError(r.slope.value, exact.slope.toNumber())).toBeLessThan(TOL);
    const sigma = r.slope.uncertainty?.kind === "sigma" ? r.slope.uncertainty.sigma : Number.NaN;
    expect(relativeError(sigma, exactSigma)).toBeLessThan(1e-6); // SSR by subtraction loses digits: looser than 1e-9
    const rho = energyDensityKcalPerKg(0.5);
    expect(relativeError(r.tdee.value, 2900 - rho * exact.slope.toNumber())).toBeLessThan(TOL);
  });

  it("quality rules: window >= 14 d, >= 10 weigh-ins, >= 80% diary; otherwise no calibration", () => {
    const good = { windowDays: 28, weighIns: linear(days28, 80, -0.05), diaryDays: 23, meanIntakeKcal: 2800 };
    expect(val(observedTdee(good)).tdee.value).toBeGreaterThan(0);
    expect(val(observedTdee({ ...good, windowDays: 28, diaryDays: 23 })).tdee.value).toBeGreaterThan(0); // 23/28 = 82%
    expect(issueCodes(observedTdee({ ...good, diaryDays: 22 }))).toEqual(["insufficient_quality"]); // 22/28 = 78.6%
    expect(issueCodes(observedTdee({ ...good, windowDays: 13, weighIns: linear([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 80, -0.05), diaryDays: 13 }))).toEqual(["insufficient_quality"]);
    expect(val(observedTdee({ ...good, windowDays: 14, weighIns: linear(days28.slice(0, 14), 80, -0.05), diaryDays: 12 })).tdee.value).toBeGreaterThan(0); // 12/14 = 85.7%
    expect(issueCodes(observedTdee({ ...good, weighIns: linear(days28.slice(0, 9), 80, -0.05) }))).toEqual(["insufficient_quality"]);
    expect(val(observedTdee({ ...good, weighIns: linear(days28.slice(0, 10), 80, -0.05) })).tdee.value).toBeGreaterThan(0);
  });

  it("refuses weigh-ins on a single day, out-of-window days, bad weights and non-integer windows", () => {
    const same = Array.from({ length: 10 }, () => ({ day: 3, kg: 80 }));
    const base = { windowDays: 28, weighIns: linear(days28, 80, -0.05), diaryDays: 26, meanIntakeKcal: 2800 };
    expect(issueCodes(observedTdee({ ...base, weighIns: same }))).toEqual(["insufficient_quality"]);
    expect(issueCodes(observedTdee({ ...base, weighIns: [...base.weighIns, { day: 40, kg: 80 }] }))).toEqual(["out_of_range"]);
    expect(issueCodes(observedTdee({ ...base, weighIns: [...base.weighIns, { day: 5, kg: Number.NaN }] }))).toEqual(["not_finite"]);
    expect(issueCodes(observedTdee({ ...base, windowDays: 28.5 }))).toEqual(["not_integer"]);
    expect(issueCodes(observedTdee({ ...base, diaryDays: 30 }))).toEqual(["out_of_range"]);
    expect(issueCodes(observedTdee({ ...base, meanIntakeKcal: -2800 }))).toEqual(["out_of_range"]);
  });

  it("property: at equal intake, a steeper weight loss gives a higher observed TDEE", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 1500, max: 5000, noNaN: true }),
        fc.double({ min: -0.2, max: 0.2, noNaN: true }),
        fc.double({ min: 0.005, max: 0.1, noNaN: true }),
        (ei, slope, drop) => {
          const at = (s: number): number =>
            val(observedTdee({ windowDays: 28, weighIns: linear(days28, 90, s), diaryDays: 28, meanIntakeKcal: ei })).tdee.value;
          return at(slope - drop) > at(slope);
        },
      ),
    );
  });
});

describe("energyEquivalentKg (SCI-EN-06 density, SNW-663)", () => {
  it("turns kcal into kg at the registry density, with the 0.3-0.7 fat-fraction interval: 1000 kcal -> 0.1777 kg (0.1398-0.2437)", () => {
    // Second path: the densities written out in MJ/kg (Hall 2011: fat 39.5, lean 7.6) and kcal = MJ / 0.004184.
    const mjPerKg = (f: number): number => f * 39.5 + (1 - f) * 7.6;
    const kg = (kcal: number, f: number): number => (kcal * 0.004184) / mjPerKg(f);
    const r = energyEquivalentKg(1000);
    if (r.status !== "ok") throw new Error("invalid");
    expect(r.value.value).toBeCloseTo(kg(1000, 0.5), 9);
    expect(r.value.value).toBeCloseTo(0.1777, 3);
    expect(r.value.low).toBeCloseTo(kg(1000, 0.7), 9);
    expect(r.value.high).toBeCloseTo(kg(1000, 0.3), 9);
  });

  it("keeps the sign (a deficit is negative, low is the more negative) and refuses what is not a number", () => {
    const r = energyEquivalentKg(-7000);
    if (r.status !== "ok") throw new Error("invalid");
    expect(r.value.value).toBeLessThan(0);
    expect(r.value.low).toBeLessThan(r.value.value);
    expect(r.value.high).toBeGreaterThan(r.value.value);
    expect(energyEquivalentKg(Number.NaN).status).toBe("invalid");
  });
});
