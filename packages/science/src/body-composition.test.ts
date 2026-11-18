import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bodyCompositionReference, calibrateWithReferences, ffmDeurenberg1991, ffmFromBia, FOOT_TO_FOOT_FFM_LOA_KG, REFERENCE_MAX_SAMPLES } from "./index";
import type { ReferenceCandidate, ReferenceSource } from "./index";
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

describe("SCI-BC-05 calibrateWithReferences (several external references)", () => {
  const estimate = (weightKg: number, impedance50kHzOhm: number) => {
    const r = bodyCompositionReference({ ...profile, samples: [{ weightKg, impedance50kHzOhm }] }, on);
    if (r.status !== "ok") throw new Error("expected ok");
    return r.value;
  };
  const cand = (source: ReferenceSource, bodyFatPercent: number, ageDays: number, w = 72, z = 500): ReferenceCandidate => ({ source, bodyFatPercent, ageDays, atReference: estimate(w, z) });
  const run = (now: ReturnType<typeof estimate>, list: ReferenceCandidate[]) => {
    const r = calibrateWithReferences(now, list, on);
    if (r.status !== "ok") throw new Error("expected ok");
    return r.value;
  };
  const range = (q: { uncertainty?: { kind: string; low?: number; high?: number } }) => q.uncertainty as { low: number; high: number };

  it("one DXA reference reproduces the SCI-BC-04 vector: offsets -0.7255..+6.0884, calibrated 14.57..14.82", () => {
    const r = run(estimate(71, 505), [cand("dxa", 15, 0)]);
    expect(r.basis).toBe("criterion");
    expect(r.differencePoints.low).toBeCloseTo(-0.7254666667, 8);
    expect(r.differencePoints.high).toBeCloseTo(6.0884444444, 8);
    expect(range(r.calibrated).low).toBeCloseTo(14.5735245975, 8);
    expect(range(r.calibrated).high).toBeCloseTo(14.8209958816, 8);
    expect(r.calibrated).toMatchObject({ provenance: "estimated", confidence: "low", method: { id: "SCI-BC-05", version: 1 } });
  });

  it("the correction is the MEDIAN of the offsets: direct equations and exact fractions agree (three DXA values, one bad day)", () => {
    // Same mornings (72 kg, 500 ohm, M, 178 cm, 30 y): equations give BF 14.274533 (Matias) and 21.088444 (Deurenberg).
    const now = estimate(71, 505);
    const r = run(now, [cand("dxa", 14, 5), cand("dxa", 16, 10), cand("dxa", 30, 20)]);
    const h = 1.78;
    const bfM = ((72 - (-2.261 + (0.327 * 178 * 178) / 500 + 0.525 * 72 + 5.462)) / 72) * 100;
    const bfD = ((72 - ((0.34e4 * h * h) / 500 + 15.34 * h + 0.273 * 72 - 0.127 * 30 + 4.56 - 12.44)) / 72) * 100;
    const medianOffsets = [bfM - 16, bfD - 16]; // median of (x-14, x-16, x-30) is x-16
    const bfNow = now.methods.map((m) => m.bodyFat.value);
    const calibrated = bfNow.map((b, k) => b - (medianOffsets[k] as number));
    expect(r.differencePoints.low).toBeCloseTo(Math.min(...medianOffsets), 9);
    expect(r.differencePoints.high).toBeCloseTo(Math.max(...medianOffsets), 9);
    expect(range(r.calibrated).low).toBeCloseTo(Math.min(...calibrated), 9);
    expect(range(r.calibrated).high).toBeCloseTo(Math.max(...calibrated), 9);
    const exactMatias = F("72").sub(F("-2.261").add(F("0.327").mul(F("178")).mul(F("178")).div(F("500"))).add(F("0.525").mul(F("72"))).add(F("5.462"))).div(F("72")).mul(F("100")).sub(F("16"));
    expect(relativeError(r.differencePoints.low, exactMatias.toNumber())).toBeLessThan(TOL);
  });

  it("an even number of references uses the mean of the two middle offsets", () => {
    const now = estimate(72, 500);
    const r = run(now, [cand("dxa", 14, 1), cand("skinfold", 18, 2)]);
    // Same mornings as now: every equation lands exactly on the mean of the two references, 16.
    expect(range(r.calibrated).low).toBeCloseTo(16, 9);
    expect(range(r.calibrated).high).toBeCloseTo(16, 9);
  });

  it("DXA/skinfolds outrank the Xiaomi app and «other»: those values are left out and do not move the result", () => {
    const now = estimate(71, 505);
    const withApp = run(now, [cand("dxa", 15, 3), cand("xiaomi_app", 9, 1), cand("other", 25, 2)]);
    const only = run(now, [cand("dxa", 15, 3)]);
    expect(withApp.basis).toBe("criterion");
    expect(withApp.used).toEqual([0]);
    expect(withApp.outranked).toEqual([1, 2]);
    expect(withApp.calibrated).toEqual(only.calibrated);
  });

  it("without DXA/skinfolds, Xiaomi-only is labelled xiaomi and anything with «other» aligned; confidence stays low", () => {
    const now = estimate(71, 505);
    expect(run(now, [cand("xiaomi_app", 12, 1)])).toMatchObject({ basis: "xiaomi", calibrated: { confidence: "low" } });
    expect(run(now, [cand("xiaomi_app", 12, 1), cand("other", 13, 2)]).basis).toBe("aligned");
  });

  it("only references within 90 days count, and at most the 5 most recent of the winning group", () => {
    const now = estimate(71, 505);
    const r = run(now, [cand("dxa", 15, 200), cand("dxa", 15, 90), cand("dxa", 15, 0), cand("dxa", 16, 1), cand("dxa", 15, 2), cand("dxa", 15, 3), cand("dxa", 15, 4), cand("dxa", 15, 5)]);
    expect(r.used).toEqual([2, 3, 4, 5, 6]);
    expect(r.older.slice().sort()).toEqual([0, 1, 7]);
    const none = calibrateWithReferences(now, [cand("dxa", 15, 91)], on);
    expect(none.status === "invalid" && none.issues[0]?.code).toBe("insufficient_quality");
  });

  it("is off by default and refuses garbage (bad percentage, source, age, mismatched equations)", () => {
    const now = estimate(72, 500);
    expect(calibrateWithReferences(now, [cand("dxa", 15, 0)], { enabled: false }).status).toBe("invalid");
    expect(calibrateWithReferences(now, [cand("dxa", 1, 0)], on).status).toBe("invalid");
    expect(calibrateWithReferences(now, [cand("dxa", Number.NaN, 0)], on).status).toBe("invalid");
    expect(calibrateWithReferences(now, [cand("bia" as ReferenceSource, 15, 0)], on).status).toBe("invalid");
    expect(calibrateWithReferences(now, [cand("dxa", 15, -1)], on).status).toBe("invalid");
    expect(calibrateWithReferences(now, [{ ...cand("dxa", 15, 0), atReference: { ...now, methods: now.methods.slice(0, 1) } }], on).status).toBe("invalid");
  });

  it("property: raising every reference by d raises every calibrated bound by d", () => {
    fc.assert(
      fc.property(fc.double({ min: 5, max: 30, noNaN: true }), fc.double({ min: 0.1, max: 5, noNaN: true }), (bf, d) => {
        const now = estimate(71, 505);
        const a = range(run(now, [cand("dxa", bf, 0)]).calibrated);
        const b = range(run(now, [cand("dxa", bf + d, 0)]).calibrated);
        return Math.abs(b.low - a.low - d) < 1e-9 && Math.abs(b.high - a.high - d) < 1e-9;
      }),
    );
  });
});
