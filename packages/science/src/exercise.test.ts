import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { deviceExerciseEnergy, runningEnergy, sessionEnergy, type Result } from "./index";
import { Fraction, relativeError } from "./test-support/exact";

const F = Fraction.of;
const TOL = 1e-9;
const ON = { enabled: true } as const;

function val<T>(r: Result<T>): T {
  if (r.status !== "ok") throw new Error(`expected ok, got ${JSON.stringify(r.issues)}`);
  return r.value;
}
const issueCodes = (r: Result<unknown>): string[] => (r.status === "invalid" ? r.issues.map((i) => i.code) : []);

/** Second road, by hand on rationals: net = 0.179 * d * W / (3.5 * 60); MET = 1 + 0.179 * (d / (t * 60)) * 60 / 3.5. */
function exactRun(d: string, t: string, w: string) {
  const c = F("0.179");
  const net = c.mul(F(d)).mul(F(w)).div(F("3.5").mul(F(60)));
  const sigma = F("0.017").mul(F(d)).mul(F(w)).div(F("210"));
  const speed = F(d).div(F(t).mul(F(60)));
  const met = F(1).add(c.mul(speed).mul(F(60)).div(F("3.5")));
  return { net: net.toNumber(), sigma: sigma.toNumber(), met: met.toNumber() };
}

describe("SCI-EN-07 runningEnergy", () => {
  it("matches the registry vector: 10 km in 50 min at 72 kg", () => {
    const r = val(runningEnergy({ distanceM: 10000, durationMin: 50, weightKg: 72 }, ON));
    expect(r.net.value).toBeCloseTo(613.714286, 6);
    expect(r.met.value).toBeCloseTo(11.228571, 6);
    expect(r.speedMs).toBeCloseTo(3.333333, 6);
    expect(r.net).toMatchObject({ unit: "kcal", provenance: "estimated", method: { id: "SCI-EN-07", version: 1 }, uncertainty: { kind: "sigma" } });
    expect(r.net.uncertainty?.kind === "sigma" && r.net.uncertainty.sigma).toBeCloseTo(58.285714, 6);
  });

  it("agrees with the exact rational road", () => {
    for (const [d, t, w] of [["10000", "50", "72"], ["5000", "21", "58.5"], ["21097.5", "105", "80"], ["42195", "200", "64"]] as const) {
      const r = val(runningEnergy({ distanceM: +d, durationMin: +t, weightKg: +w }, ON));
      const e = exactRun(d, t, w);
      expect(relativeError(r.net.value, e.net)).toBeLessThan(TOL);
      expect(relativeError(r.met.value, e.met)).toBeLessThan(TOL);
      expect(r.net.uncertainty?.kind === "sigma" && relativeError(r.net.uncertainty.sigma, e.sigma)).toBeLessThan(TOL);
    }
  });

  it("is proportional to distance and weight and does not depend on speed (inside the model)", () => {
    fc.assert(
      fc.property(fc.double({ min: 1000, max: 40000, noNaN: true }), fc.double({ min: 40, max: 120, noNaN: true }), fc.double({ min: 2.1, max: 5.9, noNaN: true }), fc.double({ min: 2.1, max: 5.9, noNaN: true }), (d, w, v1, v2) => {
        const a = val(runningEnergy({ distanceM: d, durationMin: d / v1 / 60, weightKg: w }, ON));
        const b = val(runningEnergy({ distanceM: d, durationMin: d / v2 / 60, weightKg: w }, ON));
        const doubled = val(runningEnergy({ distanceM: 2 * d, durationMin: (2 * d) / v1 / 60, weightKg: w }, ON));
        expect(relativeError(a.net.value, b.net.value)).toBeLessThan(TOL);
        expect(relativeError(doubled.net.value, 2 * a.net.value)).toBeLessThan(TOL);
        expect(a.net.value).toBeGreaterThan(0);
        // A faster run has a higher MET for the same energy: the cost is per metre, the MET per hour.
        // Only for speeds clearly apart: two nearly equal speeds give the same MET to the last floating-point digit.
        if (v2 - v1 > 0.01) expect(a.met.value).toBeLessThan(b.met.value);
      }),
    );
  });

  it("refuses speeds outside 2-6 m/s, bad inputs and a switched-off method, never returning a number", () => {
    expect(issueCodes(runningEnergy({ distanceM: 3000, durationMin: 30, weightKg: 72 }, ON))).toEqual(["out_of_range"]); // 1.67 m/s
    expect(issueCodes(runningEnergy({ distanceM: 10000, durationMin: 25, weightKg: 72 }, ON))).toEqual(["out_of_range"]); // 6.67 m/s
    expect(val(runningEnergy({ distanceM: 7200, durationMin: 60, weightKg: 72 }, ON)).speedMs).toBe(2);
    expect(val(runningEnergy({ distanceM: 21600, durationMin: 60, weightKg: 72 }, ON)).speedMs).toBe(6);
    expect(issueCodes(runningEnergy({ distanceM: 10000, durationMin: 50, weightKg: 720 }, ON))).toEqual(["out_of_range"]);
    expect(issueCodes(runningEnergy({ distanceM: Number.NaN, durationMin: 50, weightKg: 72 }, ON))).toEqual(["not_finite"]);
    expect(issueCodes(runningEnergy({ distanceM: 10000, durationMin: 0, weightKg: 72 }, ON))).toEqual(["out_of_range"]);
    expect(issueCodes(runningEnergy({ distanceM: 10000, durationMin: 50, weightKg: 72 }, { enabled: false }))).toEqual(["method_disabled"]);
  });
});

describe("SCI-EN-04 deviceExerciseEnergy", () => {
  it("takes the device kcal as gross, removes the individual resting cost of the minutes, with a ±20% band", () => {
    const r = val(deviceExerciseEnergy({ deviceKcal: 500, durationMin: 60, rmrKcalPerDay: 1881.963 }));
    const exact = F(500).sub(F("1881.963").div(F(1440)).mul(F(60))).toNumber();
    expect(relativeError(r.net.value, exact)).toBeLessThan(TOL);
    expect(r.net.value).toBeCloseTo(421.584875, 6);
    expect(r.gross).toMatchObject({ value: 500, provenance: "estimated", method: { id: "SCI-EN-04" }, uncertainty: { kind: "range", low: 400, high: 600 } });
    expect(r.net.uncertainty).toEqual({ kind: "range", low: r.net.value - 100, high: r.net.value + 100 });
  });

  it("refuses negative or missing kcal", () => {
    expect(issueCodes(deviceExerciseEnergy({ deviceKcal: -1, durationMin: 60, rmrKcalPerDay: 1800 }))).toEqual(["out_of_range"]);
    expect(issueCodes(deviceExerciseEnergy({ deviceKcal: null as unknown as number, durationMin: 60, rmrKcalPerDay: 1800 }))).toEqual(["not_finite"]);
  });
});

describe("sessionEnergy: one value per session, steps never counted twice", () => {
  const base = { weightKg: 72, rmrKcalPerDay: 1881.963 } as const;
  const on = { runningModelEnabled: true, compendiumEnabled: true } as const;

  it("a run with distance uses the running model, keeps the watch figure beside it and takes 180 steps/min out of NEAT", () => {
    const r = val(sessionEnergy({ ...base, kind: "running", durationMin: 50, distanceM: 10000, deviceKcal: 700 }, on));
    expect(r.basis).toBe("running-model");
    expect(r.basis === "running-model" && r.device?.value).toBe(700);
    expect(r.basis === "running-model" && r.net.value).toBeCloseTo(613.714286, 6);
    expect(r.excludedSteps).toBe(9000);
  });

  it("a run outside the model, or with the model off, falls back to the device; without device kcal it is not counted and keeps its steps", () => {
    const slow = val(sessionEnergy({ ...base, kind: "running", durationMin: 30, distanceM: 3000, deviceKcal: 250 }, on));
    expect(slow.basis).toBe("device");
    expect(slow.excludedSteps).toBe(5400);
    const off = val(sessionEnergy({ ...base, kind: "running", durationMin: 50, distanceM: 10000, deviceKcal: 700 }, { runningModelEnabled: false, compendiumEnabled: true }));
    expect(off.basis).toBe("device");
    expect(val(sessionEnergy({ ...base, kind: "running", durationMin: 50 }, on))).toEqual({ basis: "none", reason: "running-out-of-model", excludedSteps: 0 });
  });

  it("strength, calisthenics and other sports use the device kcal if any, otherwise are not counted (no verified MET)", () => {
    const strength = val(sessionEnergy({ ...base, kind: "other", durationMin: 60, deviceKcal: 300 }, on));
    expect(strength.basis).toBe("device");
    expect(strength.excludedSteps).toBe(0);
    expect(val(sessionEnergy({ ...base, kind: "other", durationMin: 60 }, on))).toEqual({ basis: "none", reason: "no-verified-met", excludedSteps: 0 });
    const walk = val(sessionEnergy({ ...base, kind: "on-foot", durationMin: 45, deviceKcal: 200 }, on));
    expect(walk.excludedSteps).toBe(4500);
  });

  it("property: a session is counted at most once and only a counted session removes steps", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("running", "on-foot", "other") as fc.Arbitrary<"running" | "on-foot" | "other">,
        fc.double({ min: 5, max: 300, noNaN: true }),
        fc.option(fc.double({ min: 500, max: 50000, noNaN: true }), { nil: undefined }),
        fc.option(fc.double({ min: 0, max: 3000, noNaN: true }), { nil: undefined }),
        (kind, durationMin, distanceM, deviceKcal) => {
          const r = val(sessionEnergy({ ...base, kind, durationMin, ...(distanceM === undefined ? {} : { distanceM }), ...(deviceKcal === undefined ? {} : { deviceKcal }) }, on));
          if (r.basis === "none") expect(r.excludedSteps).toBe(0);
          else expect(r.excludedSteps).toBe(Math.round((kind === "running" ? 180 : kind === "on-foot" ? 100 : 0) * durationMin));
          if (r.basis === "device") expect(deviceKcal).toBeDefined();
        },
      ),
    );
  });
});
