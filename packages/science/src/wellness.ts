import { invalid, ok, quantity, type Method, type Quantity, type Result } from "./result";
import { Checker } from "./validate";

/*
  Two DESCRIPTIVE figures from recorded nights and mornings. Registry: docs/SCIENTIFIC_METHODS.md, SCI-WE-01 and SCI-WE-02.
  Neither is a score, a state of recovery or a diagnosis, and neither estimates anything that was not recorded.
*/

const SLEEP: Method = { id: "SCI-WE-01", version: 1 };
const HRV: Method = { id: "SCI-WE-02", version: 1 };

/** Short sleep in the athletes' consensus is «<7 hours/night» (Walsh 2021); adults are recommended 7 to 9 h (Hirshkowitz 2015). */
export const SHORT_SLEEP_MINUTES = 7 * 60;
/** The fewest recordings in a week whose mean stood for the whole week in trained triathletes (Plews 2014). */
export const HRV_MIN_RECORDINGS_PER_WEEK = 3;

export interface ShortNights {
  /** Recorded nights strictly under seven hours. */
  readonly short: number;
  /** The denominator: nights WITH a duration. A night without one is unknown, neither short nor long. */
  readonly recorded: number;
  readonly provenance: "derived";
  readonly method: Method;
}

/** SCI-WE-01: how many of the recorded nights were under seven hours. `enabled` is the registry switch: the caller owns it. */
export function shortNights(sleepMinutes: readonly number[], options: { readonly enabled: boolean }): Result<ShortNights> {
  if (options.enabled !== true) return invalid([{ field: "enabled", code: "method_disabled", message: "SCI-WE-01 is switched off" }]);
  const c = new Checker();
  for (const m of sleepMinutes) c.positive("sleepMinutes", m, 1440, "min");
  if (sleepMinutes.length === 0) c.add("sleepMinutes", "insufficient_quality", "at least one recorded night is needed");
  if (c.issues.length > 0) return invalid(c.issues);
  return ok({ short: sleepMinutes.filter((m) => m < SHORT_SLEEP_MINUTES).length, recorded: sleepMinutes.length, provenance: "derived", method: SLEEP });
}

/**
 * SCI-WE-02: the mean of ln rMSSD over `days` days, given back in milliseconds (the geometric mean of the recordings).
 * Only for recordings declared as rMSSD, and only with at least three in every seven days.
 */
export function meanRmssd(rmssdMs: readonly number[], days: number, options: { readonly enabled: boolean }): Result<Quantity<"ms">> {
  if (options.enabled !== true) return invalid([{ field: "enabled", code: "method_disabled", message: "SCI-WE-02 is switched off" }]);
  const c = new Checker();
  c.integer("days", days, 7, 366);
  for (const v of rmssdMs) c.positive("rmssdMs", v, 1000, "ms");
  if (rmssdMs.length * 7 < days * HRV_MIN_RECORDINGS_PER_WEEK) c.add("rmssdMs", "insufficient_quality", "at least three recordings in every seven days are needed");
  if (c.issues.length > 0) return invalid(c.issues);
  const meanLn = rmssdMs.reduce((sum, v) => sum + Math.log(v), 0) / rmssdMs.length;
  return ok(quantity(Math.exp(meanLn), "ms", "derived", HRV));
}
