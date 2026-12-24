import { invalid, ok, range, type Method, type Range, type Result } from "./result";
import { Checker } from "./validate";

/*
  SCI-NU-05: what to eat and drink before, during and after a long session, as the published recommendations give it: intervals, never one
  number. The sources (docs/SCIENTIFIC_METHODS.md) are reviews and position stands; tolerance is individual and the app only does the sums.
*/

const METHOD: Method = { id: "SCI-NU-05", version: 1 };

export const FUEL_MAX_MINUTES = 1440;
/** Up to an hour, carbohydrate during the session is not needed (a mouth rinse or small amounts in hard efforts). */
export const FUEL_CARBS_FROM_MIN = 60;
/** Beyond two and a half hours the higher rates apply. */
export const FUEL_LONG_FROM_MIN = 150;
/** A carbohydrate meal in the hours before matters for sessions longer than this. */
export const FUEL_BEFORE_FROM_MIN = 90;
/** Sodium during the session: from two hours on (or with a high sweat rate, which the app does not know). */
export const FUEL_SODIUM_FROM_MIN = 120;

/** One source of glucose is absorbed up to about this rate: above it, glucose and fructose together are needed. */
export const SINGLE_CARB_LIMIT_G_H = 60;

export interface FuelInput {
  readonly durationMin: number;
  readonly weightKg: number;
  /** Another demanding session starts within four hours: only then the fast refill matters. */
  readonly nextWithin4h: boolean;
}

export interface FuelPlan {
  /** Carbohydrate in the 1–4 hours before; `null` for a session too short to need it. */
  readonly carbsBefore: Range<"g"> | null;
  readonly carbsPerHour: Range<"g/h"> | null;
  /** The hourly rate over the whole session. */
  readonly carbsTotal: Range<"g"> | null;
  /** Above `SINGLE_CARB_LIMIT_G_H`: glucose with fructose, and practised in training. */
  readonly mixedCarbs: boolean;
  /** A starting point to correct with thirst and sweat; `null` for a session under an hour. */
  readonly fluidPerHour: Range<"ml/h"> | null;
  readonly sodiumPerHour: Range<"mg/h"> | null;
  readonly proteinAfter: Range<"g">;
  /** Per hour, in the first hours after, only with another session soon. */
  readonly carbsAfterPerHour: Range<"g/h"> | null;
}

/** SCI-NU-05. */
export function fuelPlan(input: FuelInput): Result<FuelPlan> {
  const c = new Checker();
  c.positive("durationMin", input.durationMin, FUEL_MAX_MINUTES, "min");
  c.weightKg("weightKg", input.weightKg);
  if (c.issues.length > 0) return invalid(c.issues);
  const { durationMin, weightKg: kg } = input;
  const during = durationMin > FUEL_CARBS_FROM_MIN;
  const long = durationMin > FUEL_LONG_FROM_MIN;
  const rate = long ? { low: 60, high: 90 } : { low: 30, high: 60 };
  const hours = durationMin / 60;
  return ok({
    carbsBefore: durationMin > FUEL_BEFORE_FROM_MIN ? range(kg, 4 * kg, "g", METHOD) : null,
    carbsPerHour: during ? range(rate.low, rate.high, "g/h", METHOD) : null,
    carbsTotal: during ? range(rate.low * hours, rate.high * hours, "g", METHOD) : null,
    mixedCarbs: long,
    fluidPerHour: during ? range(400, 800, "ml/h", METHOD) : null,
    sodiumPerHour: durationMin > FUEL_SODIUM_FROM_MIN ? range(300, 600, "mg/h", METHOD) : null,
    proteinAfter: range(0.25 * kg, 0.4 * kg, "g", METHOD),
    carbsAfterPerHour: input.nextWithin4h ? range(kg, 1.2 * kg, "g/h", METHOD) : null,
  });
}

/** SCI-NU-05: what to drink after, 150 % of the weight lost (1 kg lost ≈ 1 l of sweat). Weight not lost is nothing to replace. */
export function rehydration(weightLostKg: number): Result<number> {
  const c = new Checker();
  c.range("weightLostKg", weightLostKg, 0, 10, "kg");
  return c.issues.length > 0 ? invalid(c.issues) : ok(1500 * weightLostKg);
}
