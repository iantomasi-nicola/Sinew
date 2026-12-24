import { invalid, ok, quantity, type Method, type Quantity, type Result } from "./result";
import { ols } from "./regression";
import { Checker } from "./validate";

const method = (id: Method["id"]): Method => ({ id, version: 1 });

export interface Effort {
  readonly timeS: number;
  readonly distanceM: number;
}

/** The distances the linear model was verified on (Smyth & Muniz-Pumares 2020, full text): 400 to 5000 m. */
export const CRITICAL_SPEED_MIN_M = 400;
export const CRITICAL_SPEED_MAX_M = 5000;

/**
 * SCI-TR-02: critical speed and D' from the linear distance-time model D = CS * t + D'.
 * Needs maximal efforts over at least three different distances from 400 to 5000 m (400/800/5000 m preferred). Longer races are
 * run below the critical speed, so they would pull the slope down: they are refused, not fitted.
 * A negative D' is returned as computed (the fit is not forced): the caller decides how to show it.
 */
export function criticalSpeed(efforts: readonly Effort[]): Result<{
  readonly criticalSpeed: Quantity<"m/s">;
  readonly dPrime: Quantity<"m">;
  readonly rSquared: number;
}> {
  const c = new Checker();
  if (new Set(efforts.map((e) => e.distanceM)).size < 3) c.add("efforts", "insufficient_quality", "efforts over at least three different distances are needed");
  for (const e of efforts) {
    c.range("timeS", e.timeS, 10, 86400, "s");
    c.range("distanceM", e.distanceM, CRITICAL_SPEED_MIN_M, CRITICAL_SPEED_MAX_M, "m");
  }
  if (c.issues.length > 0) return invalid(c.issues);
  const fit = ols(efforts.map((e) => e.timeS), efforts.map((e) => e.distanceM));
  if (fit === null) return invalid([{ field: "efforts", code: "insufficient_quality", message: "efforts need at least two distinct times" }]);
  if (fit.slope <= 0) return invalid([{ field: "efforts", code: "out_of_range", message: "distance must grow with time (critical speed > 0)" }]);
  const m = method("SCI-TR-02");
  return ok({
    criticalSpeed: quantity(fit.slope, "m/s", "derived", m),
    dPrime: quantity(fit.intercept, "m", "derived", m),
    rSquared: fit.rSquared,
  });
}

/** Half marathon, metres: the Riegel prediction is validated up to here and refused beyond. */
export const HALF_MARATHON_M = 21097.5;
/** Shortest distance, known or target. The shortest race in Vickers 2016 is 5 km: 3-5 km is a declared extrapolation, below there is no number. */
export const RIEGEL_MIN_M = 3000;

const RIEGEL_K = 1.07;
const RIEGEL_K_LOW = 1.06;
const RIEGEL_K_HIGH = 1.08;

/**
 * SCI-TR-03: Riegel T2 = T1 * (D2/D1)^k with k = 1.07 (Vickers 2016) and the 1.06-1.08 band.
 * Refuses distances under RIEGEL_MIN_M, and a target beyond the half marathon with "beyond_half_marathon": no single number for the marathon.
 */
export function riegelPrediction(input: {
  readonly knownTimeS: number;
  readonly knownDistanceM: number;
  readonly targetDistanceM: number;
}): Result<Quantity<"s">> {
  const c = new Checker();
  c.range("knownTimeS", input.knownTimeS, 10, 86400, "s");
  c.range("knownDistanceM", input.knownDistanceM, RIEGEL_MIN_M, 100000, "m");
  if (c.range("targetDistanceM", input.targetDistanceM, RIEGEL_MIN_M, 100000, "m") && input.targetDistanceM > HALF_MARATHON_M) {
    c.add("targetDistanceM", "beyond_half_marathon", "Riegel is validated up to the half marathon and underestimates longer races");
  }
  if (c.issues.length > 0) return invalid(c.issues);
  const ratio = input.targetDistanceM / input.knownDistanceM;
  const at = (k: number): number => input.knownTimeS * ratio ** k;
  // For a shorter target a higher k gives the shorter time, so order the band explicitly.
  const [low, high] = [at(RIEGEL_K_LOW), at(RIEGEL_K_HIGH)].sort((a, b) => a - b) as [number, number];
  return ok(quantity(at(RIEGEL_K), "s", "derived", method("SCI-TR-03"), { uncertainty: { kind: "range", low, high } }));
}
