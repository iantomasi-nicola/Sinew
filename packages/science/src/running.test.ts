import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { criticalSpeed } from "./index";
import { exactOls, relativeError } from "./test-support/exact";

const TOL = 1e-9;

const efforts = [
  { timeS: 75, distanceM: 400 },
  { timeS: 165, distanceM: 800 },
  { timeS: 1200, distanceM: 5000 },
];

describe("SCI-TR-02 criticalSpeed", () => {
  it("matches the registry vector: CS 4.0759931 m/s, D' 110.190 m", () => {
    const r = criticalSpeed(efforts);
    if (r.status !== "ok") throw new Error("expected ok");
    expect(r.value.criticalSpeed.value).toBeCloseTo(4.0759931, 7);
    expect(r.value.dPrime.value).toBeCloseTo(110.19, 3);
    expect(r.value.criticalSpeed).toMatchObject({ unit: "m/s", provenance: "derived", method: { id: "SCI-TR-02", version: 1 } });
    expect(r.value.dPrime).toMatchObject({ unit: "m", provenance: "derived" });
    expect(r.value.rSquared).toBeGreaterThan(0.999);
  });

  it("agrees with a direct three-point formula and exact rational least squares", () => {
    const sets = [efforts, [{ timeS: 62.5, distanceM: 400 }, { timeS: 140, distanceM: 800 }, { timeS: 410, distanceM: 1500 }, { timeS: 1050, distanceM: 4000 }]];
    for (const set of sets) {
      const t = set.map((e) => e.timeS);
      const d = set.map((e) => e.distanceM);
      const n = set.length;
      const mt = t.reduce((a, b) => a + b, 0) / n;
      const md = d.reduce((a, b) => a + b, 0) / n;
      const cs = t.reduce((a, ti, i) => a + (ti - mt) * ((d[i] as number) - md), 0) / t.reduce((a, ti) => a + (ti - mt) ** 2, 0);
      const exact = exactOls(t, d);
      const r = criticalSpeed(set);
      if (r.status !== "ok") throw new Error("expected ok");
      expect(relativeError(r.value.criticalSpeed.value, cs)).toBeLessThan(TOL);
      expect(relativeError(r.value.dPrime.value, md - cs * mt)).toBeLessThan(TOL);
      expect(relativeError(r.value.criticalSpeed.value, exact.slope.toNumber())).toBeLessThan(TOL);
      expect(relativeError(r.value.dPrime.value, exact.intercept.toNumber())).toBeLessThan(TOL);
    }
  });

  it("returns a negative D' as computed instead of forcing it", () => {
    const r = criticalSpeed([{ timeS: 130, distanceM: 400 }, { timeS: 400, distanceM: 1480 }, { timeS: 1000, distanceM: 3880 }]);
    expect(r.status === "ok" && r.value.dPrime.value).toBeLessThan(0);
  });

  it("refuses fewer than three efforts, a single duration, decreasing data, NaN and negatives", () => {
    const codes = (e: Parameters<typeof criticalSpeed>[0]): string[] => {
      const r = criticalSpeed(e);
      return r.status === "invalid" ? r.issues.map((i) => i.code) : [];
    };
    expect(codes(efforts.slice(0, 2))).toEqual(["insufficient_quality"]);
    expect(codes([{ timeS: 100, distanceM: 400 }, { timeS: 100, distanceM: 800 }, { timeS: 100, distanceM: 1200 }])).toEqual(["insufficient_quality"]);
    expect(codes([{ timeS: 100, distanceM: 1200 }, { timeS: 200, distanceM: 800 }, { timeS: 300, distanceM: 400 }])).toEqual(["out_of_range"]);
    expect(codes([...efforts, { timeS: Number.NaN, distanceM: 1000 }])).toEqual(["not_finite"]);
    expect(codes([...efforts, { timeS: -5, distanceM: 1000 }])).toEqual(["out_of_range"]);
  });

  it("refuses efforts outside 400-5000 m, the distances of Smyth 2020: a half marathon would pull the slope down", () => {
    for (const long of [{ timeS: 2520, distanceM: 10000 }, { timeS: 5700, distanceM: 21097.5 }, { timeS: 13, distanceM: 100 }]) {
      const r = criticalSpeed([...efforts, long]);
      expect(r.status === "invalid" && r.issues.map((i) => [i.field, i.code])).toEqual([["distanceM", "out_of_range"]]);
    }
  });

  it("needs three DIFFERENT distances: the same distance twice is not a third point", () => {
    const r = criticalSpeed([{ timeS: 75, distanceM: 400 }, { timeS: 80, distanceM: 400 }, { timeS: 1200, distanceM: 5000 }]);
    expect(r.status === "invalid" && r.issues.map((i) => i.code)).toEqual(["insufficient_quality"]);
  });

  it("property: faster efforts at every distance give a higher critical speed", () => {
    fc.assert(
      fc.property(fc.double({ min: 0.5, max: 0.95, noNaN: true }), (scale) => {
        const base = criticalSpeed(efforts);
        const faster = criticalSpeed(efforts.map((e) => ({ ...e, timeS: e.timeS * scale })));
        return base.status === "ok" && faster.status === "ok" && faster.value.criticalSpeed.value > base.value.criticalSpeed.value;
      }),
    );
  });
});
