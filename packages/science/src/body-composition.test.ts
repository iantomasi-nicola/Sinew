import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bodyCompositionReference, compareWithReference, ffmDeurenberg1991, ffmFromBia, FOOT_TO_FOOT_FFM_LOA_KG, REFERENCE_MAX_SAMPLES } from "./index";
import { Fraction, relativeError } from "./test-support/exact";

const F = Fraction.of;
const TOL = 1e-9;
const input = { sex: "male", weightKg: 72, heightCm: 178, resistanceOhm: 500 } as const;
const on = { enabled: true };

describe("SCI-BC-01 ffmFromBia (experimental)", () => {
  it("matches the registry vector: FFM 61.722336 kg, BF 14.2745%, low confidence", () => {
    const r = ffmFromBia(input, on);
    if (r.status !== "ok") throw new Error("expected ok");
    expect(r.value.ffm.value).toBeCloseTo(61.722336, 6);
    expect(r.value.bodyFat.value).toBeCloseTo(14.2745, 4);
    expect(r.value.ffm).toMatchObject({ unit: "kg", provenance: "estimated", confidence: "low", method: { id: "SCI-BC-01", version: 1 } });
    expect(r.value.bodyFat).toMatchObject({ unit: "%", provenance: "estimated", confidence: "low" });
  });

  it("agrees with the direct float and exact forms for both sexes", () => {
    for (const [sex, w, h, res] of [["male", "72", "178", "500"], ["female", "60.4", "166", "612.5"], ["male", "91", "188", "431"]] as const) {
      const s = sex === "male" ? 1 : 0;
      const ffm = -2.261 + (0.327 * +h * +h) / +res + 0.525 * +w + 5.462 * s;
      const bf = ((+w - ffm) / +w) * 100;
      const exactFfm = F("-2.261")
        .add(F("0.327").mul(F(h)).mul(F(h)).div(F(res)))
        .add(F("0.525").mul(F(w)))
        .add(F("5.462").mul(F(String(s))));
      const exactBf = F(w).sub(exactFfm).div(F(w)).mul(F("100"));
      const r = ffmFromBia({ sex, weightKg: +w, heightCm: +h, resistanceOhm: +res }, on);
      if (r.status !== "ok") throw new Error("expected ok");
      expect(relativeError(r.value.ffm.value, ffm)).toBeLessThan(TOL);
      expect(relativeError(r.value.ffm.value, exactFfm.toNumber())).toBeLessThan(TOL);
      expect(relativeError(r.value.bodyFat.value, bf)).toBeLessThan(TOL);
      expect(relativeError(r.value.bodyFat.value, exactBf.toNumber())).toBeLessThan(TOL);
    }
  });

  it("registry: the abstract reads Stature/R; Bennett 2024 (full text) applies it as cm² / R50 · 0.327; H/R would give an impossible BF", () => {
    const literalAbstract = -2.261 + (0.327 * 178) / 500 + 0.525 * 72 + 5.462;
    const bfAbstract = ((72 - literalAbstract) / 72) * 100;
    expect(bfAbstract).toBeGreaterThan(40); // not credible for a trained athlete
    const r = ffmFromBia(input, on);
    expect(r.status === "ok" && r.value.bodyFat.value).toBeLessThan(20);
  });

  it("is off unless the caller turns it on explicitly: no global state", () => {
    for (const enabled of [false, undefined as unknown as boolean]) {
      const r = ffmFromBia(input, { enabled });
      expect(r.status === "invalid" && r.issues.map((i) => i.code)).toEqual(["method_disabled"]);
    }
    expect(ffmFromBia(input, on).status).toBe("ok");
    expect(ffmFromBia(input, { enabled: false }).status).toBe("invalid");
  });

  it("refuses metres as centimetres, absurd resistance, NaN, negatives and unknown sex", () => {
    const codes = (r: ReturnType<typeof ffmFromBia>): string[] => (r.status === "invalid" ? r.issues.map((i) => i.code) : []);
    expect(codes(ffmFromBia({ ...input, heightCm: 1.78 }, on))).toEqual(["unit_suspect"]);
    expect(codes(ffmFromBia({ ...input, heightCm: 1780 }, on))).toEqual(["out_of_range"]);
    expect(codes(ffmFromBia({ ...input, resistanceOhm: 0 }, on))).toEqual(["out_of_range"]);
    expect(codes(ffmFromBia({ ...input, resistanceOhm: Number.NaN }, on))).toEqual(["not_finite"]);
    expect(codes(ffmFromBia({ ...input, weightKg: -72 }, on))).toEqual(["out_of_range"]);
    expect(codes(ffmFromBia({ ...input, sex: "x" as "male" }, on))).toEqual(["out_of_range"]);
  });

  it("property: with everything else fixed, a higher resistance gives a lower FFM and a heavier body a higher one", () => {
    const ffm = (weightKg: number, resistanceOhm: number): number => {
      const r = ffmFromBia({ ...input, weightKg, resistanceOhm }, on);
      if (r.status !== "ok") throw new Error("expected ok");
      return r.value.ffm.value;
    };
    fc.assert(
      fc.property(fc.double({ min: 40, max: 200, noNaN: true }), fc.double({ min: 200, max: 1000, noNaN: true }), fc.double({ min: 1, max: 100, noNaN: true }), (w, res, d) => {
        return ffm(w, res + d) < ffm(w, res) && ffm(w + d, res) > ffm(w, res);
      }),
    );
  });
});

const profile = { sex: "male", heightCm: 178, ageYears: 30 } as const;
const deurenberg = { sex: "male", weightKg: 72, heightCm: 178, impedanceOhm: 500, ageYears: 30 } as const;

describe("SCI-BC-03 ffmDeurenberg1991 (comparison equation)", () => {
  it("matches the registry vector: FFM 56.81632 kg, BF 21.088444%", () => {
    const r = ffmDeurenberg1991(deurenberg, on);
    if (r.status !== "ok") throw new Error("expected ok");
    expect(r.value.ffm.value).toBeCloseTo(56.81632, 9);
    expect(r.value.bodyFat.value).toBeCloseTo(21.0884444444, 8);
    expect(r.value.ffm).toMatchObject({ unit: "kg", provenance: "estimated", confidence: "low", method: { id: "SCI-BC-03", version: 1 } });
  });

  it("agrees with the exact form (height in metres, 10^4 factor) for both sexes", () => {
    for (const [sex, w, h, z, a] of [["male", "72", "178", "500", "30"], ["female", "60.4", "166", "612.5", "41"], ["male", "91", "188", "431", "16"]] as const) {
      const s = sex === "male" ? 1 : 0;
      const hm = F(h).div(F("100"));
      const exact = F("0.340").mul(F("10000")).mul(hm).mul(hm).div(F(z))
        .add(F("15.34").mul(hm)).add(F("0.273").mul(F(w))).sub(F("0.127").mul(F(a))).add(F("4.56").mul(F(String(s)))).sub(F("12.44"));
      const r = ffmDeurenberg1991({ sex, weightKg: +w, heightCm: +h, impedanceOhm: +z, ageYears: +a }, on);
      if (r.status !== "ok") throw new Error("expected ok");
      expect(relativeError(r.value.ffm.value, exact.toNumber())).toBeLessThan(TOL);
      expect(relativeError(r.value.bodyFat.value, F(w).sub(exact).div(F(w)).mul(F("100")).toNumber())).toBeLessThan(TOL);
    }
  });

  it("is off unless turned on and refuses ages outside its population (16..83) and metres", () => {
    const codes = (r: ReturnType<typeof ffmDeurenberg1991>): string[] => (r.status === "invalid" ? r.issues.map((i) => i.code) : []);
    expect(codes(ffmDeurenberg1991(deurenberg, { enabled: false }))).toEqual(["method_disabled"]);
    expect(codes(ffmDeurenberg1991({ ...deurenberg, ageYears: 15 }, on))).toEqual(["out_of_range"]);
    expect(codes(ffmDeurenberg1991({ ...deurenberg, ageYears: 84 }, on))).toEqual(["out_of_range"]);
    expect(codes(ffmDeurenberg1991({ ...deurenberg, heightCm: 1.78 }, on))).toEqual(["unit_suspect"]);
    expect(codes(ffmDeurenberg1991({ ...deurenberg, impedanceOhm: Number.NaN }, on))).toEqual(["not_finite"]);
  });
});

describe("SCI-BC-04 bodyCompositionReference (range between equations on averaged mornings)", () => {
  const samples = [{ weightKg: 72, impedance50kHzOhm: 500 }, { weightKg: 71.6, impedance50kHzOhm: 510 }, { weightKg: 72.4, impedance50kHzOhm: 490 }];

  it("averages weight and impedance, then shows the range between Matias and Deurenberg (registry vector)", () => {
    const r = bodyCompositionReference({ ...profile, samples }, on);
    if (r.status !== "ok") throw new Error("expected ok");
    expect(r.value.n).toBe(3);
    expect(r.value.weightKg).toBeCloseTo(72, 12);
    expect(r.value.methods.map((m) => m.method.id)).toEqual(["SCI-BC-01", "SCI-BC-03"]);
    expect(r.value.ffm.uncertainty).toEqual({ kind: "range", low: expect.closeTo(56.81632, 9) as number, high: expect.closeTo(61.722336, 9) as number });
    expect(r.value.bodyFat.uncertainty).toMatchObject({ kind: "range" });
    expect(r.value.bodyFat.value).toBeCloseTo(17.6814888889, 8);
    expect(r.value.ffm).toMatchObject({ provenance: "estimated", confidence: "low", extrapolated: true, method: { id: "SCI-BC-04", version: 1 } });
    expect(r.value.individualError.ffmKg).toBe(FOOT_TO_FOOT_FFM_LOA_KG);
    expect(r.value.individualError.bodyFatPoints).toBeCloseTo(7.1527777778, 8);
  });

  it("second road: the range equals the two single equations applied to the means", () => {
    const r = bodyCompositionReference({ ...profile, samples }, on);
    const a = ffmFromBia({ sex: "male", weightKg: 72, heightCm: 178, resistanceOhm: 500 }, on);
    const b = ffmDeurenberg1991(deurenberg, on);
    if (r.status !== "ok" || a.status !== "ok" || b.status !== "ok") throw new Error("expected ok");
    expect(relativeError(r.value.ffm.value, (a.value.ffm.value + b.value.ffm.value) / 2)).toBeLessThan(TOL);
  });

  it("is off by default, needs at least one and at most REFERENCE_MAX_SAMPLES mornings, refuses garbage", () => {
    const codes = (r: ReturnType<typeof bodyCompositionReference>): string[] => (r.status === "invalid" ? r.issues.map((i) => i.code) : []);
    expect(codes(bodyCompositionReference({ ...profile, samples }, { enabled: false }))).toEqual(["method_disabled"]);
    expect(codes(bodyCompositionReference({ ...profile, samples: [] }, on))).toEqual(["insufficient_quality"]);
    expect(codes(bodyCompositionReference({ ...profile, samples: Array.from({ length: REFERENCE_MAX_SAMPLES + 1 }, () => samples[0] as (typeof samples)[number]) }, on))).toEqual(["out_of_range"]);
    expect(codes(bodyCompositionReference({ ...profile, samples: [{ weightKg: 72, impedance50kHzOhm: 0 }] }, on))).toEqual(["out_of_range"]);
  });

  it("property: the lower FFM bound is never above the upper one, and both fall as impedance rises", () => {
    fc.assert(
      fc.property(fc.double({ min: 45, max: 140, noNaN: true }), fc.double({ min: 250, max: 900, noNaN: true }), fc.double({ min: 1, max: 100, noNaN: true }), (w, z, d) => {
        const at = (imp: number) => {
          const r = bodyCompositionReference({ ...profile, samples: [{ weightKg: w, impedance50kHzOhm: imp }] }, on);
          if (r.status !== "ok" || r.value.ffm.uncertainty?.kind !== "range") throw new Error("expected ok");
          return r.value.ffm.uncertainty;
        };
        const now = at(z);
        const higher = at(z + d);
        return now.low <= now.high && higher.low < now.low && higher.high < now.high;
      }),
    );
  });
});

describe("SCI-BC-04 compareWithReference (external reference)", () => {
  const estimate = (weightKg: number, impedance50kHzOhm: number) => {
    const r = bodyCompositionReference({ ...profile, samples: [{ weightKg, impedance50kHzOhm }] }, on);
    if (r.status !== "ok") throw new Error("expected ok");
    return r.value;
  };

  it("matches the registry vector: DXA 15.0% on the reference days, later mornings calibrated to 14.57..14.82%", () => {
    const r = compareWithReference(estimate(71, 505), estimate(72, 500), 15);
    if (r.status !== "ok") throw new Error("expected ok");
    expect(r.value.differencePoints.low).toBeCloseTo(-0.7254666667, 8);
    expect(r.value.differencePoints.high).toBeCloseTo(6.0884444444, 8);
    expect(r.value.calibrated.uncertainty).toEqual({ kind: "range", low: expect.closeTo(14.5735245975, 8) as number, high: expect.closeTo(14.8209958816, 8) as number });
    expect(r.value.calibrated).toMatchObject({ provenance: "estimated", confidence: "low", method: { id: "SCI-BC-04" } });
  });

  it("on the reference days themselves the calibrated value IS the reference", () => {
    const r = compareWithReference(estimate(72, 500), estimate(72, 500), 15);
    if (r.status !== "ok" || r.value.calibrated.uncertainty?.kind !== "range") throw new Error("expected ok");
    expect(r.value.calibrated.uncertainty.low).toBeCloseTo(15, 12);
    expect(r.value.calibrated.uncertainty.high).toBeCloseTo(15, 12);
  });

  it("refuses a reference outside 2..70%", () => {
    expect(compareWithReference(estimate(72, 500), estimate(72, 500), 1).status).toBe("invalid");
    expect(compareWithReference(estimate(72, 500), estimate(72, 500), Number.NaN).status).toBe("invalid");
  });
});
