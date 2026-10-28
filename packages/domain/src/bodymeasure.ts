import { isIsoDate, type IsoDate } from "./calendar";
import { daysOf, movingAverage, type AveragePoint, type CheckinError, type WeightPoint } from "./checkin";
import type { Provenance } from "./provenance";
import { err, ok, type Result } from "./result";

/**
 * Body measurements: tape circumferences (waist, hips, chest, ...) typed by the user, in centimetres.
 * Only arithmetic over what was recorded: no body-fat estimate, no waist/hip or waist/height reading
 * (those belong to the scientific registry). A day without a value for a site is "not recorded", never zero.
 */

/** The closed list of sites: the ten the old Engine's measurement sheet offered. */
export const BODY_SITES = ["neck", "shoulders", "chest", "waist", "hips", "arm-right", "arm-left", "thigh-right", "thigh-left", "calf"] as const;
export type BodySite = (typeof BODY_SITES)[number];

export function isBodySite(value: unknown): value is BodySite {
  return typeof value === "string" && (BODY_SITES as readonly string[]).includes(value);
}

/** Longest note kept with a measurement. */
export const MAX_MEASUREMENT_NOTE = 500;
/** A circumference above this is a typing error, not a body (cm). */
export const MAX_CIRCUMFERENCE_CM = 300;

export type BodyMeasureError = "invalid-id" | "invalid-day" | "invalid-site" | "invalid-value" | "invalid-note";

export type BodyMeasurement = Readonly<{
  id: string;
  day: IsoDate;
  site: BodySite;
  /** The unit is part of the value: always centimetres. */
  value: number;
  unit: "cm";
  note?: string;
  /** Read with a tape by the user: a measurement, not an estimate. */
  provenance: Extract<Provenance, "measured">;
  /** Where the number comes from: typed by the user. */
  source: "user";
}>;

export type BodyMeasurementInput = Readonly<{
  id: string;
  day: IsoDate;
  site: BodySite;
  /** Centimetres, greater than 0. */
  valueCm: number;
  note?: string;
}>;

export function createBodyMeasurement(input: BodyMeasurementInput): Result<BodyMeasurement, BodyMeasureError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (!isIsoDate(input.day)) return err("invalid-day");
  if (!isBodySite(input.site)) return err("invalid-site");
  if (typeof input.valueCm !== "number" || !Number.isFinite(input.valueCm) || !(input.valueCm > 0) || input.valueCm > MAX_CIRCUMFERENCE_CM) return err("invalid-value");
  if (input.note !== undefined && (typeof input.note !== "string" || input.note.length > MAX_MEASUREMENT_NOTE)) return err("invalid-note");
  return ok(Object.freeze({
    id: input.id,
    day: input.day,
    site: input.site,
    value: input.valueCm,
    unit: "cm" as const,
    ...(input.note === undefined ? {} : { note: input.note }),
    provenance: "measured" as const,
    source: "user" as const,
  }));
}

/** One recorded value of one site on one day. */
export type MeasurementPoint = Readonly<{ day: IsoDate; value: number }>;

/**
 * The recorded values of one site, ordered by day, ONE per day: with several measurements of the site on the same day
 * the LAST one in input order wins (a correction typed later replaces the earlier reading). Days without a value are absent.
 */
export function measurementSeries(measurements: readonly BodyMeasurement[], site: BodySite): readonly MeasurementPoint[] {
  const byDay = new Map<IsoDate, number>();
  for (const m of measurements) if (m.site === site) byDay.set(m.day, m.value);
  return [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([day, value]) => Object.freeze({ day, value }));
}

export type MeasurementChange = Readonly<{
  firstDay: IsoDate;
  lastDay: IsoDate;
  first: number;
  last: number;
  /** `last - first` in cm: negative means smaller. Plain subtraction, no reading of it. */
  deltaCm: number;
}>;

/**
 * Last minus first recorded value inside `from..to` (both inclusive). `null` when the window holds fewer than two
 * recorded values: one reading is not a change, and no reading is not zero.
 */
export function measurementChange(series: readonly MeasurementPoint[], from: IsoDate, to: IsoDate): Result<MeasurementChange | null, BodyMeasureError | "invalid-range"> {
  if (!isIsoDate(from) || !isIsoDate(to)) return err("invalid-day");
  if (from > to) return err("invalid-range");
  const inside = series.filter((p) => p.day >= from && p.day <= to);
  const first = inside[0];
  const last = inside[inside.length - 1];
  if (first === undefined || last === undefined || inside.length < 2) return ok(null);
  return ok(Object.freeze({ firstDay: first.day, lastDay: last.day, first: first.value, last: last.value, deltaCm: last.value - first.value }));
}

/** Value on `to` minus value on `from`; `null` unless both days have a recorded value. */
export function measurementChangeBetween(series: readonly MeasurementPoint[], from: IsoDate, to: IsoDate): Result<number | null, BodyMeasureError> {
  if (!isIsoDate(from) || !isIsoDate(to)) return err("invalid-day");
  const a = series.find((p) => p.day === from);
  const b = series.find((p) => p.day === to);
  return ok(a === undefined || b === undefined ? null : b.value - a.value);
}

/**
 * Trailing mean over `windowDays` days at each day of `from..to`, by the same `movingAverage` as the weight (not a copy):
 * the sparse series is spread over the calendar first, days without a value stay `null` and are not filled.
 */
export function measurementAverage(series: readonly MeasurementPoint[], from: IsoDate, to: IsoDate, windowDays: number): Result<readonly AveragePoint[], BodyMeasureError | CheckinError> {
  const days = daysOf(from, to);
  if (!days.ok) return days;
  const byDay = new Map<IsoDate, number>(series.map((p) => [p.day, p.value]));
  // `WeightPoint` is the shape `movingAverage` takes; here its number is centimetres.
  const dense: readonly WeightPoint[] = days.value.map((day) => ({ day, weightKg: byDay.get(day) ?? null }));
  return movingAverage(dense, windowDays);
}
