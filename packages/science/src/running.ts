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
