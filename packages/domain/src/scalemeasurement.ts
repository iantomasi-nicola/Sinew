import { addDays, daysBetween, isIsoDate, type IsoDate } from "./calendar";
import { createWeighIn, type CheckinError, type WeighIn } from "./checkin";
import { err, ok, type Result } from "./result";

/**
 * Smart-scale measurement (Xiaomi S400 class): weight plus the RAW impedance at two frequencies.
 * This module keeps and shows raw data only. It never derives fat, lean mass, water or any other body-composition
 * quantity (that belongs to a separate module with formulas chosen by the scientific review, docs/AI_BOUNDARIES.md),
 * never invents phase angle or reactance, and never corrects a value. A missing impedance is `undefined`, never 0.
 */
export type ScaleError =
  | "invalid-id"
  | "invalid-day"
  | "invalid-minute"
  | "invalid-weight"
  | "invalid-impedance"
  | "invalid-heart-rate"
  | "invalid-standard"
  | "invalid-reason"
  | "reason-on-standard"
  | "invalid-note"
  | "invalid-device"
  | "invalid-smoothed"
  | "invalid-window"
  | "invalid-tolerance"
  | "invalid-range"
  | "range-too-long"
  | "invalid-decimals"
  | "invalid-separator"
  | "invalid-selection"
  | "invalid-text"
  | "invalid-value";

export const NON_STANDARD_REASONS = ["after-training", "after-meal", "not-fasted", "socks", "travel", "illness", "other"] as const;
export type NonStandardReason = (typeof NON_STANDARD_REASONS)[number];

/**
 * Plausibility bounds of the SENSOR reading, in ohm, used only to reject garbage (0, 5000, NaN) from a broken packet.
 * They are NOT physiology: no value inside them is "normal" or "healthy", and none outside them says anything about a body.
 */
export const IMPEDANCE_SENSOR_RANGE_OHM = Object.freeze({ min: 100, max: 1500 });
/** Same idea for the heart rate the scale broadcasts, in beats per minute: a packet filter, not a statement about a heart. */
export const HEART_RATE_SENSOR_RANGE_BPM = Object.freeze({ min: 25, max: 250 });
const MAX_WEIGHT_KG = 500;
const MINUTES_PER_DAY = 1440;
const MAX_RANGE_DAYS = 3660;

export type ScaleMeasurement = Readonly<{
  id: string;
  day: IsoDate;
  /** 0..1439, local minute of the day (no clock is read here: the caller supplies it). */
  minuteOfDay: number;
  weightKg: number;
  /** Raw, ohm at 50 kHz; absent = not received. */
  impedance50kHzOhm?: number;
  /** Raw, ohm at 250 kHz; absent = not received. */
  impedance250kHzOhm?: number;
  /** Raw heart rate broadcast by the scale, bpm; absent = not received. */
  heartRateBpm?: number;
  /** Taken under the weighing protocol (morning, fasted, barefoot). */
  standard: boolean;
  nonStandardReason?: NonStandardReason;
  note?: string;
  deviceModel?: string;
  firmwareSmoothed?: boolean;
  /** Derived at creation: both frequencies present. A single packet is valid but not complete. */
  complete: boolean;
}>;

export type ScaleMeasurementInput = Readonly<{
  id: string;
  day: IsoDate;
  minuteOfDay: number;
  weightKg: number;
  impedance50kHzOhm?: number | undefined;
  impedance250kHzOhm?: number | undefined;
  heartRateBpm?: number | undefined;
  standard: boolean;
  nonStandardReason?: NonStandardReason | undefined;
  note?: string | undefined;
  deviceModel?: string | undefined;
  firmwareSmoothed?: boolean | undefined;
}>;

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function blank(value: unknown): boolean {
  return typeof value !== "string" || value.trim() === "";
}

function impedanceOk(value: number | undefined): boolean {
  return value === undefined || (finite(value) && value >= IMPEDANCE_SENSOR_RANGE_OHM.min && value <= IMPEDANCE_SENSOR_RANGE_OHM.max);
}

export function createScaleMeasurement(input: ScaleMeasurementInput): Result<ScaleMeasurement, ScaleError> {
  if (blank(input.id)) return err("invalid-id");
  if (!isIsoDate(input.day)) return err("invalid-day");
  if (!finite(input.minuteOfDay) || !Number.isInteger(input.minuteOfDay) || input.minuteOfDay < 0 || input.minuteOfDay >= MINUTES_PER_DAY) {
    return err("invalid-minute");
  }
  if (!finite(input.weightKg) || !(input.weightKg > 0) || input.weightKg > MAX_WEIGHT_KG) return err("invalid-weight");
  if (!impedanceOk(input.impedance50kHzOhm) || !impedanceOk(input.impedance250kHzOhm)) return err("invalid-impedance");
  const hr = input.heartRateBpm;
  if (hr !== undefined && !(finite(hr) && hr >= HEART_RATE_SENSOR_RANGE_BPM.min && hr <= HEART_RATE_SENSOR_RANGE_BPM.max)) return err("invalid-heart-rate");
  if (typeof input.standard !== "boolean") return err("invalid-standard");
  if (input.nonStandardReason !== undefined) {
    if (!(NON_STANDARD_REASONS as readonly unknown[]).includes(input.nonStandardReason)) return err("invalid-reason");
    if (input.standard) return err("reason-on-standard");
  }
  if (input.note !== undefined && typeof input.note !== "string") return err("invalid-note");
  if (input.deviceModel !== undefined && typeof input.deviceModel !== "string") return err("invalid-device");
  if (input.firmwareSmoothed !== undefined && typeof input.firmwareSmoothed !== "boolean") return err("invalid-smoothed");
  return ok(Object.freeze({
    id: input.id,
    day: input.day,
    minuteOfDay: input.minuteOfDay,
    weightKg: input.weightKg,
    ...(input.impedance50kHzOhm === undefined ? {} : { impedance50kHzOhm: input.impedance50kHzOhm }),
    ...(input.impedance250kHzOhm === undefined ? {} : { impedance250kHzOhm: input.impedance250kHzOhm }),
    ...(input.heartRateBpm === undefined ? {} : { heartRateBpm: input.heartRateBpm }),
    standard: input.standard,
    ...(input.nonStandardReason === undefined ? {} : { nonStandardReason: input.nonStandardReason }),
    ...(input.note === undefined ? {} : { note: input.note }),
    ...(input.deviceModel === undefined ? {} : { deviceModel: input.deviceModel }),
    ...(input.firmwareSmoothed === undefined ? {} : { firmwareSmoothed: input.firmwareSmoothed }),
    complete: input.impedance50kHzOhm !== undefined && input.impedance250kHzOhm !== undefined,
  }));
}

// ---------------------------------------------------------------------------------------------
// Protocol check: warnings only, never a correction and never a rejection
// ---------------------------------------------------------------------------------------------

export type ProtocolOptions = Readonly<{
  /** Declared morning window, minutes of the day, inclusive. */
  morningFromMinute: number;
  morningToMinute: number;
  /** A weigh-in this far (minutes) from the median time of the previous standard ones is flagged. */
  usualToleranceMinutes: number;
}>;

export type ProtocolWarning =
  | Readonly<{ code: "outside-morning-window"; minuteOfDay: number; fromMinute: number; toMinute: number }>
  | Readonly<{ code: "non-standard"; reason: NonStandardReason | null }>
  | Readonly<{ code: "single-frequency"; present: "50kHz" | "250kHz" | "none" }>
  | Readonly<{ code: "firmware-smoothed" }>
  | Readonly<{ code: "differs-from-usual-time"; minuteOfDay: number; usualMinute: number; differenceMinutes: number }>;

function validMinute(m: unknown): m is number {
  return finite(m) && Number.isInteger(m) && m >= 0 && m < MINUTES_PER_DAY;
}

function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = (sorted.length - (sorted.length % 2)) / 2;
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** Non-blocking, machine-readable warnings; the UI words them (i18n). Values are never altered. */
export function protocolCheck(
  measurement: ScaleMeasurement,
  options: ProtocolOptions,
  previousStandardMinutes: readonly number[] = [],
): Result<readonly ProtocolWarning[], ScaleError> {
  if (!validMinute(options.morningFromMinute) || !validMinute(options.morningToMinute) || options.morningFromMinute > options.morningToMinute) {
    return err("invalid-window");
  }
  if (!finite(options.usualToleranceMinutes) || options.usualToleranceMinutes < 0) return err("invalid-tolerance");
  if (!previousStandardMinutes.every(validMinute)) return err("invalid-minute");
  const out: ProtocolWarning[] = [];
  const m = measurement.minuteOfDay;
  if (m < options.morningFromMinute || m > options.morningToMinute) {
    out.push({ code: "outside-morning-window", minuteOfDay: m, fromMinute: options.morningFromMinute, toMinute: options.morningToMinute });
  }
  if (!measurement.standard) out.push({ code: "non-standard", reason: measurement.nonStandardReason ?? null });
  if (!measurement.complete) {
    const present = measurement.impedance50kHzOhm !== undefined ? "50kHz" : measurement.impedance250kHzOhm !== undefined ? "250kHz" : "none";
    out.push({ code: "single-frequency", present });
  }
  if (measurement.firmwareSmoothed === true) out.push({ code: "firmware-smoothed" });
  if (previousStandardMinutes.length > 0) {
    const usual = medianOf(previousStandardMinutes);
    const diff = m >= usual ? m - usual : usual - m;
    if (diff > options.usualToleranceMinutes) {
      out.push({ code: "differs-from-usual-time", minuteOfDay: m, usualMinute: usual, differenceMinutes: diff });
    }
  }
  return ok(Object.freeze(out));
}

// ---------------------------------------------------------------------------------------------
// Link to the check-in weigh-in
// ---------------------------------------------------------------------------------------------

/** Raw weight only, source "scale". No body fat: that is computed elsewhere with reviewed formulas. */
export function toWeighIn(measurement: ScaleMeasurement, id: string): Result<WeighIn, CheckinError> {
  return createWeighIn({
    id,
    day: measurement.day,
    weightKg: measurement.weightKg,
    source: "scale",
    ...(measurement.note === undefined ? {} : { note: measurement.note }),
  });
}

// ---------------------------------------------------------------------------------------------
// Raw series
// ---------------------------------------------------------------------------------------------

/** Plain arithmetic mean of the present values with the number of samples; `null` mean with no sample. */
export function rawMean(values: readonly (number | null | undefined)[]): Readonly<{ mean: number | null; n: number }> {
  let sum = 0;
  let n = 0;
  for (const v of values) {
    if (v === null || v === undefined || !finite(v)) continue;
    sum += v;
    n += 1;
  }
  return Object.freeze({ mean: n === 0 ? null : sum / n, n });
}

/** Z250 / Z50 as a raw ratio; `null` unless both are present. It is NOT interpreted anywhere. */
export function impedanceRatio(measurement: ScaleMeasurement): number | null {
  const z50 = measurement.impedance50kHzOhm;
  const z250 = measurement.impedance250kHzOhm;
  if (z50 === undefined || z250 === undefined) return null;
  return z250 / z50;
}

export type RawPoint = Readonly<{
  day: IsoDate;
  /** Measurements used that day. */
  n: number;
  /** Mean over the measurements used; `null` = nothing that day (not zero). */
  weightKg: number | null;
  impedance50kHzOhm: number | null;
  /** Samples behind the 50 kHz mean. */
  n50: number;
  impedance250kHzOhm: number | null;
  n250: number;
  /** Ratio of the two daily means; `null` unless both exist. */
  impedanceRatio: number | null;
}>;

export type RawSeries = Readonly<{
  points: readonly RawPoint[];
  daysWithData: number;
  /** Days with data / days of the range (0..1). */
  coverage: number;
}>;

export type RawSeriesOptions = Readonly<{ includeNonStandard?: boolean }>;

export function rawSeries(
  measurements: readonly ScaleMeasurement[],
  from: IsoDate,
  to: IsoDate,
  options: RawSeriesOptions = {},
): Result<RawSeries, ScaleError> {
  if (!isIsoDate(from) || !isIsoDate(to)) return err("invalid-day");
  const span = daysBetween(from, to);
  if (span < 0) return err("invalid-range");
  if (span + 1 > MAX_RANGE_DAYS) return err("range-too-long");
  const byDay = new Map<IsoDate, ScaleMeasurement[]>();
  for (const m of measurements) {
    if (!m.standard && options.includeNonStandard !== true) continue;
    const list = byDay.get(m.day) ?? [];
    list.push(m);
    byDay.set(m.day, list);
  }
  const points: RawPoint[] = [];
  let daysWithData = 0;
  for (let i = 0; i <= span; i += 1) {
    const day = addDays(from, i);
    const list = byDay.get(day) ?? [];
    const w = rawMean(list.map((m) => m.weightKg));
    const z50 = rawMean(list.map((m) => m.impedance50kHzOhm));
    const z250 = rawMean(list.map((m) => m.impedance250kHzOhm));
    if (list.length > 0) daysWithData += 1;
    points.push(Object.freeze({
      day,
      n: list.length,
      weightKg: w.mean,
      impedance50kHzOhm: z50.mean,
      n50: z50.n,
      impedance250kHzOhm: z250.mean,
      n250: z250.n,
      impedanceRatio: z50.mean === null || z250.mean === null ? null : z250.mean / z50.mean,
    }));
  }
  return ok(Object.freeze({ points: Object.freeze(points), daysWithData, coverage: daysWithData / (span + 1) }));
}

// ---------------------------------------------------------------------------------------------
// Sharing: text and card model (no drawing, no hard-wired language)
// ---------------------------------------------------------------------------------------------

export const METRIC_KEYS = ["weekAverage", "change", "impedance50kHz", "impedance250kHz", "impedanceRatio"] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

export type ShareLabels = Readonly<{
  title: string;
  weight: string;
  weekAverage: string;
  change: string;
  impedance50kHz: string;
  impedance250kHz: string;
  impedanceRatio: string;
  /** Unit of weight, e.g. "kg" (supplied by the UI). */
  weightUnit: string;
  impedanceUnit: string;
}>;

export type ShareInput = Readonly<{
  day: IsoDate;
  weightKg: number;
  weekAverageKg?: number | undefined;
  changeKg?: number | undefined;
  impedance50kHzOhm?: number | undefined;
  impedance250kHzOhm?: number | undefined;
  labels: ShareLabels;
  /** 0..3 digits after the separator. */
  decimals: number;
  decimalSeparator: "," | ".";
}>;

const MAX_DECIMALS = 3;
const MAX_ABS = 1e9;
const ROUND_EPS = 1e-9;

function floorOf(x: number): number {
  const r = x % 1;
  return r === 0 ? x : r > 0 ? x - r : x - r - 1;
}

/** Round half up (toward +infinity) to `decimals` digits, as text with the chosen separator. No Math, no toFixed. */
export function formatDecimal(value: number, decimals: number, separator: "," | "."): Result<string, ScaleError> {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DECIMALS) return err("invalid-decimals");
  if (separator !== "," && separator !== ".") return err("invalid-separator");
  if (!finite(value) || value > MAX_ABS || value < -MAX_ABS) return err("invalid-value");
  let p = 1;
  for (let i = 0; i < decimals; i += 1) p *= 10;
  // ROUND_EPS absorbs binary noise such as 78.45 * 10 = 784.4999999...
  const scaled = floorOf(value * p + 0.5 + ROUND_EPS);
  const negative = scaled < 0;
  const abs = negative ? -scaled : scaled;
  const digits = String(abs).padStart(decimals + 1, "0");
  const int = digits.slice(0, digits.length - decimals);
  const frac = digits.slice(digits.length - decimals);
  const body = decimals === 0 ? int : `${int}${separator}${frac}`;
  return ok(negative ? `-${body}` : body);
}

function signed(text: string): string {
  if (text.startsWith("-")) return text;
  const zero = [...text].every((c) => c === "0" || c === "," || c === ".");
  return zero ? text : `+${text}`;
}

type Formatted = Readonly<{ weight: string; weekAverage: string | null; change: string | null; z50: string | null; z250: string | null; ratio: string | null }>;

function format(input: ShareInput): Result<Formatted, ScaleError> {
  if (!isIsoDate(input.day)) return err("invalid-day");
  if (!finite(input.weightKg) || !(input.weightKg > 0) || input.weightKg > MAX_WEIGHT_KG) return err("invalid-weight");
  for (const text of Object.values(input.labels)) if (typeof text !== "string") return err("invalid-text");
  const sep = input.decimalSeparator;
  const one = (v: number | undefined, d: number): Result<string | null, ScaleError> => (v === undefined ? ok(null) : formatDecimal(v, d, sep));
  const weight = formatDecimal(input.weightKg, input.decimals, sep);
  if (!weight.ok) return weight;
  const average = one(input.weekAverageKg, input.decimals);
  if (!average.ok) return average;
  const change = one(input.changeKg, input.decimals);
  if (!change.ok) return change;
  const z50 = one(input.impedance50kHzOhm, 0);
  if (!z50.ok) return z50;
  const z250 = one(input.impedance250kHzOhm, 0);
  if (!z250.ok) return z250;
  const a = input.impedance50kHzOhm;
  const b = input.impedance250kHzOhm;
  const ratio = a === undefined || b === undefined || !(a > 0) ? ok(null) : formatDecimal(b / a, MAX_DECIMALS, sep);
  if (!ratio.ok) return ratio;
  return ok({
    weight: weight.value,
    weekAverage: average.value,
    change: change.value === null ? null : signed(change.value),
    z50: z50.value,
    z250: z250.value,
    ratio: ratio.value,
  });
}

/** Compact multi-line text for a chat app. A missing value omits its line; it is never shown as 0. */
export function shareText(input: ShareInput): Result<string, ScaleError> {
  const f = format(input);
  if (!f.ok) return f;
  const l = input.labels;
  const lines = [`${l.title} · ${input.day}`, `${l.weight}: ${f.value.weight} ${l.weightUnit}`];
  if (f.value.weekAverage !== null) lines.push(`${l.weekAverage}: ${f.value.weekAverage} ${l.weightUnit}`);
  if (f.value.change !== null) lines.push(`${l.change}: ${f.value.change} ${l.weightUnit}`);
  return ok(lines.join("\n"));
}

export type ShareCardMetric = Readonly<{ key: MetricKey; label: string; value: string; unit: string }>;

export type ShareCardModel = Readonly<{
  width: 1080;
  height: 1920;
  title: string;
  day: IsoDate;
  main: Readonly<{ label: string; value: string; unit: string }>;
  /** Fixed order (METRIC_KEYS), only the selected ones that have a value. */
  metrics: readonly ShareCardMetric[];
}>;

/** Data model of the 9:16 card. Same formatter as the text, so the numbers can never diverge. Draws nothing. */
export function shareCardModel(input: ShareInput, selected: readonly MetricKey[]): Result<ShareCardModel, ScaleError> {
  if (!selected.every((k) => (METRIC_KEYS as readonly unknown[]).includes(k))) return err("invalid-selection");
  const keys = METRIC_KEYS.filter((k) => selected.includes(k));
  if (keys.length < 2 || keys.length > 4) return err("invalid-selection");
  const f = format(input);
  if (!f.ok) return f;
  const l = input.labels;
  const table: Readonly<Record<MetricKey, ShareCardMetric | null>> = {
    weekAverage: f.value.weekAverage === null ? null : { key: "weekAverage", label: l.weekAverage, value: f.value.weekAverage, unit: l.weightUnit },
    change: f.value.change === null ? null : { key: "change", label: l.change, value: f.value.change, unit: l.weightUnit },
    impedance50kHz: f.value.z50 === null ? null : { key: "impedance50kHz", label: l.impedance50kHz, value: f.value.z50, unit: l.impedanceUnit },
    impedance250kHz: f.value.z250 === null ? null : { key: "impedance250kHz", label: l.impedance250kHz, value: f.value.z250, unit: l.impedanceUnit },
    impedanceRatio: f.value.ratio === null ? null : { key: "impedanceRatio", label: l.impedanceRatio, value: f.value.ratio, unit: "" },
  };
  const metrics: ShareCardMetric[] = [];
  for (const key of keys) {
    const m = table[key];
    if (m !== null) metrics.push(Object.freeze(m));
  }
  return ok(Object.freeze({
    width: 1080,
    height: 1920,
    title: l.title,
    day: input.day,
    main: Object.freeze({ label: l.weight, value: f.value.weight, unit: l.weightUnit }),
    metrics: Object.freeze(metrics),
  }));
}
