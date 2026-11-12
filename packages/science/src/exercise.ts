import { compendiumEnergy, type CompendiumEnergy } from "./compendium";
import type { CompendiumSport } from "./compendium-2024";
import { invalid, ok, quantity, type Method, type Quantity, type Result } from "./result";
import { Checker } from "./validate";

/*
  Exercise energy (EAT) of one recorded session, and the steps of that session that everyday movement (NEAT) must not count again.
  Registry: docs/SCIENTIFIC_METHODS.md, SCI-EN-04 (net of the resting cost; device kcal; Compendium MET), SCI-EN-05 (steps excluded)
  and SCI-EN-07 (running).
*/

const RUNNING: Method = { id: "SCI-EN-07", version: 1 };
const EXERCISE: Method = { id: "SCI-EN-04", version: 1 };

/** Net O2 cost of level running above rest, mL O2 per kg per metre, independent of speed (di Prampero 1986). */
export const RUNNING_COST_ML_PER_KG_M = 0.179;
/** Between-runner SD of that cost in the same study, mL O2 per kg per metre. */
const RUNNING_COST_SD_ML_PER_KG_M = 0.017;
/** The Compendium's own convention: 1 MET = 3.5 mL O2/kg/min ≈ 1 kcal/kg/h, so 210 mL O2 per kcal (Herrmann 2024). */
const ML_O2_PER_KG_H_AT_ONE_MET = 3.5 * 60;
/** Speeds where the model applies, m/s (engineering choice declared in the registry: jog/walk transition to the low end of 6-7 m/s). */
export const RUNNING_SPEED_MIN_MS = 2;
export const RUNNING_SPEED_MAX_MS = 6;

/**
 * SCI-EN-07: net energy of level running from distance, kcal = C * d * W / 210, plus the gross MET equivalent of the mean speed
 * (1 + C * v[m/min] / 3.5) to place it beside the Compendium. Net means above the individual rest, which the TDEE already counts once.
 * `enabled` is the registry switch: the caller owns it. Elevation and wind are not modelled (registry limits).
 */
export function runningEnergy(
  input: { readonly distanceM: number; readonly durationMin: number; readonly weightKg: number },
  options: { readonly enabled: boolean },
): Result<{ readonly net: Quantity<"kcal">; readonly met: Quantity<"MET">; readonly speedMs: number }> {
  if (options.enabled !== true) return invalid([{ field: "enabled", code: "method_disabled", message: "SCI-EN-07 is switched off" }]);
  const c = new Checker();
  c.positive("distanceM", input.distanceM, 300000, "m");
  c.positive("durationMin", input.durationMin, 1440, "min");
  c.weightKg("weightKg", input.weightKg);
  if (c.issues.length > 0) return invalid(c.issues);
  const speedMs = input.distanceM / (input.durationMin * 60);
  if (speedMs < RUNNING_SPEED_MIN_MS || speedMs > RUNNING_SPEED_MAX_MS) {
    return invalid([{ field: "speed", code: "out_of_range", message: `mean speed must be between ${RUNNING_SPEED_MIN_MS} and ${RUNNING_SPEED_MAX_MS} m/s, got ${speedMs}` }]);
  }
  const net = (RUNNING_COST_ML_PER_KG_M * input.distanceM * input.weightKg) / ML_O2_PER_KG_H_AT_ONE_MET;
  const sigma = (RUNNING_COST_SD_ML_PER_KG_M * input.distanceM * input.weightKg) / ML_O2_PER_KG_H_AT_ONE_MET;
  const met = 1 + (RUNNING_COST_ML_PER_KG_M * speedMs * 60) / 3.5;
  return ok({
    net: quantity(net, "kcal", "estimated", RUNNING, { uncertainty: { kind: "sigma", sigma } }),
    met: quantity(met, "MET", "estimated", RUNNING),
    speedMs,
  });
}

/** Wrist devices: no device under 20% error on energy (Shcherbina 2017). The band is that lower bound of the error. */
const DEVICE_ERROR = 0.2;

/**
 * SCI-EN-04, device branch: the kcal a watch reported for a session, taken as GROSS (resting cost included, a declared assumption)
 * and made net by removing the individual resting cost of the same minutes. Estimated by the device, never a measurement.
 */
export function deviceExerciseEnergy(input: {
  readonly deviceKcal: number;
  readonly durationMin: number;
  readonly rmrKcalPerDay: number;
}): Result<{ readonly gross: Quantity<"kcal">; readonly net: Quantity<"kcal"> }> {
  const c = new Checker();
  c.range("deviceKcal", input.deviceKcal, 0, 15000, "kcal");
  c.positive("durationMin", input.durationMin, 1440, "min");
  c.positive("rmrKcalPerDay", input.rmrKcalPerDay, 6000, "kcal/d");
  if (c.issues.length > 0) return invalid(c.issues);
  const gross = input.deviceKcal;
  const net = gross - (input.rmrKcalPerDay / 1440) * input.durationMin;
  const band = (value: number) => ({ uncertainty: { kind: "range" as const, low: value - DEVICE_ERROR * gross, high: value + DEVICE_ERROR * gross } });
  return ok({ gross: quantity(gross, "kcal", "estimated", EXERCISE, band(gross)), net: quantity(net, "kcal", "estimated", EXERCISE, band(net)) });
}

/** How a session moves: running has its own model; walking and hiking are on foot; everything else (strength, calisthenics, cycling...) is "other". */
export type SessionKind = "running" | "on-foot" | "other";

/** Steps per minute taken out of the day's NEAT for a counted session. Walking: the registry's 100 (Tudor-Locke 2019); running: 180 (Luedke 2021, upper side). */
export const STEPS_PER_MIN_WALKING = 100;
export const STEPS_PER_MIN_RUNNING = 180;

export type SessionEnergy =
  | {
      readonly basis: "running-model";
      readonly net: Quantity<"kcal">;
      readonly met: Quantity<"MET">;
      /** The watch's figure for the same session, shown beside, never added. */
      readonly device?: Quantity<"kcal">;
      readonly excludedSteps: number;
    }
  | { readonly basis: "device"; readonly gross: Quantity<"kcal">; readonly net: Quantity<"kcal">; readonly excludedSteps: number }
  | ({ readonly basis: "compendium"; readonly excludedSteps: number } & CompendiumEnergy)
  /** No verified way to estimate it: it is not counted, and its steps stay in NEAT (counted there once, as walking). */
  | { readonly basis: "none"; readonly reason: "no-verified-met" | "running-out-of-model" | "beyond-compendium"; readonly excludedSteps: 0 };

/**
 * One value per session, never two (registry SCI-EN-04/07), the more individual reading first: running with distance and a speed
 * in range → SCI-EN-07 (measured distance); otherwise the device kcal (the person's own heart rate or power); otherwise the
 * Compendium code of the sport (a population mean); otherwise not counted. A counted session on foot takes its steps out of NEAT,
 * so the same steps never count twice.
 */
export function sessionEnergy(
  input: {
    readonly kind: SessionKind;
    /** The sport's Compendium activity, when the table has one; running has its own model and is never looked up. */
    readonly compendium?: CompendiumSport;
    readonly durationMin: number;
    readonly distanceM?: number;
    readonly deviceKcal?: number;
    readonly weightKg: number;
    readonly rmrKcalPerDay: number;
  },
  options: { readonly runningModelEnabled: boolean; readonly compendiumEnabled: boolean },
): Result<SessionEnergy> {
  const c = new Checker();
  c.positive("durationMin", input.durationMin, 1440, "min");
  if (c.issues.length > 0) return invalid(c.issues);
  const cadence = input.kind === "running" ? STEPS_PER_MIN_RUNNING : input.kind === "on-foot" ? STEPS_PER_MIN_WALKING : 0;
  const excludedSteps = Math.round(cadence * input.durationMin);
  const device = input.deviceKcal === undefined ? null : deviceExerciseEnergy({ deviceKcal: input.deviceKcal, durationMin: input.durationMin, rmrKcalPerDay: input.rmrKcalPerDay });
  if (device !== null && device.status === "invalid") return device;
  let runningMissed = false;
  if (input.kind === "running" && input.distanceM !== undefined && input.distanceM > 0) {
    const run = runningEnergy({ distanceM: input.distanceM, durationMin: input.durationMin, weightKg: input.weightKg }, { enabled: options.runningModelEnabled });
    if (run.status === "ok") {
      return ok({ basis: "running-model", net: run.value.net, met: run.value.met, excludedSteps, ...(device === null ? {} : { device: device.value.gross }) });
    }
    if (run.issues.some((i) => i.field !== "speed" && i.code !== "method_disabled")) return run;
    runningMissed = true;
  } else if (input.kind === "running") {
    runningMissed = true;
  }
  if (device !== null) return ok({ basis: "device", gross: device.value.gross, net: device.value.net, excludedSteps });
  if (input.compendium !== undefined && input.kind !== "running" && options.compendiumEnabled) {
    const met = compendiumEnergy(
      {
        sport: input.compendium,
        durationMin: input.durationMin,
        weightKg: input.weightKg,
        rmrKcalPerDay: input.rmrKcalPerDay,
        ...(input.distanceM === undefined ? {} : { distanceM: input.distanceM }),
      },
      { enabled: true },
    );
    if (met.status === "invalid") return met;
    if (met.value !== null) return ok({ basis: "compendium", ...met.value, excludedSteps });
    return ok({ basis: "none", reason: "beyond-compendium", excludedSteps: 0 });
  }
  return ok({ basis: "none", reason: runningMissed ? "running-out-of-model" : "no-verified-met", excludedSteps: 0 });
}
