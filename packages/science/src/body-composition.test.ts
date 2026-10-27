import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ffmFromBia } from "./index";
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

  it("registry ambiguity: the abstract reads H/R, the registry adopts H^2/R; H/R would give an impossible BF", () => {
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
