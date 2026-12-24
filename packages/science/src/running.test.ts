import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { criticalSpeed, HALF_MARATHON_M, riegelPrediction } from "./index";
import { exactOls, exactPower, Fraction, relativeError } from "./test-support/exact";

const F = Fraction.of;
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
    for (const long of [{ timeS: 2520, distanceM: 10000 }, { timeS: 5700, distanceM: HALF_MARATHON_M }, { timeS: 13, distanceM: 100 }]) {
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

describe("SCI-TR-03 riegelPrediction", () => {
  const tenK = { knownTimeS: 2700, knownDistanceM: 10000 };

  it("matches the registry vector: 10 km in 45:00 -> half marathon 100.032 min (k 1.06 / 1.08: 99.288 / 100.782)", () => {
    const r = riegelPrediction({ ...tenK, targetDistanceM: HALF_MARATHON_M });
    if (r.status !== "ok") throw new Error("expected ok");
    expect(r.value.value / 60).toBeCloseTo(100.032, 3);
    expect(r.value).toMatchObject({ unit: "s", provenance: "derived", method: { id: "SCI-TR-03", version: 1 } });
    expect(r.value.uncertainty?.kind === "range" && r.value.uncertainty.low / 60).toBeCloseTo(99.288, 3);
    expect(r.value.uncertainty?.kind === "range" && r.value.uncertainty.high / 60).toBeCloseTo(100.782, 3);
  });

  it("agrees with the direct float form and a rational-arithmetic power (exp/ln series, no floats)", () => {
    for (const [t1, d1, d2] of [["2700", "10000", "21097.5"], ["1260", "5000", "10000"], ["6000", "21097.5", "5000"], ["660", "3000", "5000"]] as const) {
      const ratio = +d2 / +d1;
      const direct = (k: number): number => +t1 * ratio ** k;
      const exactK = (k: string): number => +t1 * exactPower(F(d2).div(F(d1)), F(k));
      const r = riegelPrediction({ knownTimeS: +t1, knownDistanceM: +d1, targetDistanceM: +d2 });
      if (r.status !== "ok") throw new Error("expected ok");
      expect(relativeError(r.value.value, direct(1.07))).toBeLessThan(TOL);
      expect(relativeError(r.value.value, exactK("1.07"))).toBeLessThan(TOL);
      const band = r.value.uncertainty;
      if (band?.kind !== "range") throw new Error("expected a range");
      expect(relativeError(band.low, Math.min(direct(1.06), direct(1.08)))).toBeLessThan(TOL);
      expect(relativeError(band.high, Math.max(exactK("1.06"), exactK("1.08")))).toBeLessThan(TOL);
    }
  });

  it("same distance returns the same time; the band stays ordered for shorter targets", () => {
    const same = riegelPrediction({ ...tenK, targetDistanceM: 10000 });
    expect(same.status === "ok" && same.value.value).toBeCloseTo(2700, 9);
    const shorter = riegelPrediction({ ...tenK, targetDistanceM: 5000 });
    if (shorter.status !== "ok" || shorter.value.uncertainty?.kind !== "range") throw new Error("expected a range");
    expect(shorter.value.uncertainty.low).toBeLessThan(shorter.value.value);
    expect(shorter.value.uncertainty.high).toBeGreaterThan(shorter.value.value);
  });

  it("accepts exactly the half marathon and refuses anything longer, with a typed error", () => {
    expect(riegelPrediction({ ...tenK, targetDistanceM: HALF_MARATHON_M }).status).toBe("ok");
    for (const target of [HALF_MARATHON_M + 0.1, 30000, 42195]) {
      const r = riegelPrediction({ ...tenK, targetDistanceM: target });
      expect(r.status === "invalid" && r.issues.map((i) => i.code)).toEqual(["beyond_half_marathon"]);
    }
  });

  it("refuses distances under 3 km, known or target: Vickers 2016 has no race shorter than 5 km", () => {
    for (const x of [{ knownDistanceM: 1500, targetDistanceM: 10000 }, { knownDistanceM: 10000, targetDistanceM: 1500 }]) {
      const r = riegelPrediction({ knownTimeS: 2700, ...x });
      expect(r.status === "invalid" && r.issues.map((i) => i.code)).toEqual(["out_of_range"]);
    }
    expect(riegelPrediction({ knownTimeS: 2700, knownDistanceM: 10000, targetDistanceM: 3000 }).status).toBe("ok");
  });

  it("refuses kilometres as metres, NaN, zero and negatives", () => {
    const codes = (x: Partial<Parameters<typeof riegelPrediction>[0]>): string[] => {
      const r = riegelPrediction({ ...tenK, targetDistanceM: 5000, ...x });
      return r.status === "invalid" ? r.issues.map((i) => i.code) : [];
    };
    expect(codes({ knownDistanceM: 10 })).toEqual(["out_of_range"]);
    expect(codes({ targetDistanceM: 21.0975 })).toEqual(["out_of_range"]);
    expect(codes({ knownTimeS: 0 })).toEqual(["out_of_range"]);
    expect(codes({ knownTimeS: -2700 })).toEqual(["out_of_range"]);
    expect(codes({ knownTimeS: Number.NaN })).toEqual(["not_finite"]);
  });

  it("property: a longer target takes longer, and a slower known time predicts slower", () => {
    fc.assert(
      fc.property(fc.double({ min: 600, max: 7200, noNaN: true }), fc.double({ min: 3000, max: 10000, noNaN: true }), fc.double({ min: 1.05, max: 2 }), (t, d2, grow) => {
        const d3 = Math.min(HALF_MARATHON_M, d2 * grow);
        fc.pre(d3 > d2 * 1.01);
        const at = (time: number, dist: number): number => {
          const r = riegelPrediction({ knownTimeS: time, knownDistanceM: 5000, targetDistanceM: dist });
          if (r.status !== "ok") throw new Error("expected ok");
          return r.value.value;
        };
        return at(t, d3) > at(t, d2) && at(t + 1, d2) > at(t, d2);
      }),
    );
  });
});
