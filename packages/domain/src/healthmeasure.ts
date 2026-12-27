import { isIsoDate, type IsoDate } from "./calendar";
import type { Provenance } from "./provenance";
import { err, ok, type Result } from "./result";

/**
 * Health measures the person types from a cuff, a glucose meter or a laboratory report: blood pressure, blood glucose and
 * blood tests. A register and nothing else: no threshold of ours, no class, no advice. The only comparison is with the reference
 * range the person copied from their own report, and it says where the number is, not what it means.
 *
 * The limits below catch typing errors (a swapped unit, a missing decimal point): they are not clinical limits.
 */

export const HEALTH_KINDS = ["pressure", "glucose", "labs"] as const;
export type HealthKind = (typeof HEALTH_KINDS)[number];
export const GLUCOSE_UNITS = ["mg/dL", "mmol/L"] as const;
export type GlucoseUnit = (typeof GLUCOSE_UNITS)[number];
/** When the glucose was taken, as the person says it. */
export const GLUCOSE_MOMENTS = ["fasting", "after-meal", "other"] as const;
export type GlucoseMoment = (typeof GLUCOSE_MOMENTS)[number];

export const MAX_HEALTH_NOTE = 500;
/** The text of a report pasted as it is. */
export const MAX_HEALTH_ATTACHMENT = 10_000;
export const MAX_LAB_RESULTS = 60;
export const MAX_LAB_NAME = 80;
export const MAX_LAB_UNIT = 24;

export type HealthMeasureError =
  | "invalid-id"
  | "invalid-day"
  | "invalid-time"
  | "invalid-note"
  | "invalid-attachment"
  | "invalid-pressure"
  | "diastolic-not-below"
  | "invalid-pulse"
  | "invalid-glucose"
  | "invalid-unit"
  | "invalid-moment"
  | "invalid-range"
  | "no-results"
  | "too-many-results"
  | "invalid-result-name"
  | "invalid-result-value"
  | "duplicate-result";

/** The range the person copied from the laboratory report, in the unit of the value. One end alone is common («< 200»). */
export type ReferenceRange = Readonly<{ low?: number; high?: number }>;

export type LabResult = Readonly<{
  name: string;
  value: number;
  /** The laboratory wrote «< 0.5» or «> 60»: the true value is beyond `value`, not equal to it. */
  bound?: "below" | "above";
  /** As written on the report; empty when the result has none (a ratio). */
  unit: string;
  range?: ReferenceRange;
}>;

type Common = Readonly<{
  id: string;
  day: IsoDate;
  /** `HH:MM`, when known. */
  time?: string;
  note?: string;
  /** Text of the report, pasted. */
  attachment?: string;
  /** Read on a device or by a laboratory: a measurement, not an estimate. */
  provenance: Extract<Provenance, "measured">;
  /** Typed by the person. */
  source: "user";
}>;

export type PressureMeasure = Common &
  Readonly<{
    kind: "pressure";
    /** mmHg. */ systolic: number;
    /** mmHg. */ diastolic: number;
    /** Beats per minute. */ pulse?: number;
    /** The ranges the person wrote (for example given by the doctor), in mmHg; compared with `rangePlace`, never interpreted. */
    systolicRange?: ReferenceRange;
    diastolicRange?: ReferenceRange;
  }>;
/** Value and range stay in the unit they were typed in: a conversion is only for showing. */
export type GlucoseMeasure = Common & Readonly<{ kind: "glucose"; value: number; unit: GlucoseUnit; moment: GlucoseMoment; range?: ReferenceRange }>;
export type LabPanel = Common & Readonly<{ kind: "labs"; results: readonly LabResult[] }>;
export type HealthMeasure = PressureMeasure | GlucoseMeasure | LabPanel;

type CommonInput = Readonly<{ id: string; day: IsoDate; time?: string; note?: string; attachment?: string }>;
export type HealthMeasureInput =
  | (CommonInput & Readonly<{ kind: "pressure"; systolic: number; diastolic: number; pulse?: number; systolicRange?: ReferenceRange; diastolicRange?: ReferenceRange }>)
  | (CommonInput & Readonly<{ kind: "glucose"; value: number; unit: GlucoseUnit; moment: GlucoseMoment; range?: ReferenceRange }>)
  | (CommonInput & Readonly<{ kind: "labs"; results: readonly LabResult[] }>);

/** Molar mass of glucose, C6H12O6, in g/mol (PubChem CID 5793; register SCI-UN-01). */
export const GLUCOSE_MOLAR_MASS = 180.16;
/** mg/dL in one mmol/L: 180.16 g/mol is 180.16 mg/mmol, and a litre is ten decilitres. */
export const GLUCOSE_MGDL_PER_MMOLL = GLUCOSE_MOLAR_MASS / 10;

/** The same concentration in the other unit, not rounded. Only for glucose: every substance has its own factor. */
export function convertGlucose(value: number, from: GlucoseUnit, to: GlucoseUnit): number {
  if (from === to) return value;
  return to === "mg/dL" ? value * GLUCOSE_MGDL_PER_MMOLL : value / GLUCOSE_MGDL_PER_MMOLL;
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const between = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const MAX_VALUE = 1e9;

function rangeOf(range: ReferenceRange | undefined): Result<ReferenceRange | undefined, "invalid-range"> {
  if (range === undefined || (range.low === undefined && range.high === undefined)) return ok(undefined);
  const { low, high } = range;
  if (low !== undefined && !between(low, -MAX_VALUE, MAX_VALUE)) return err("invalid-range");
  if (high !== undefined && !between(high, -MAX_VALUE, MAX_VALUE)) return err("invalid-range");
  if (low !== undefined && high !== undefined && low > high) return err("invalid-range");
  return ok(Object.freeze({ ...(low === undefined ? {} : { low }), ...(high === undefined ? {} : { high }) }));
}

/** Two results with this same key are the same test: name and unit without case, accents and extra spaces. Different units are never one series. */
export function labKey(name: string, unit: string): string {
  const fold = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
  return `${fold(name)}|${fold(unit)}`;
}

function resultsOf(raw: readonly LabResult[]): Result<readonly LabResult[], HealthMeasureError> {
  if (!Array.isArray(raw) || raw.length === 0) return err("no-results");
  if (raw.length > MAX_LAB_RESULTS) return err("too-many-results");
  const seen = new Set<string>();
  const out: LabResult[] = [];
  for (const r of raw as readonly LabResult[]) {
    if (typeof r.name !== "string" || r.name.trim() === "" || r.name.trim().length > MAX_LAB_NAME) return err("invalid-result-name");
    if (typeof r.unit !== "string" || r.unit.trim().length > MAX_LAB_UNIT) return err("invalid-unit");
    if (!between(r.value, -MAX_VALUE, MAX_VALUE) || (r.bound !== undefined && r.bound !== "below" && r.bound !== "above")) return err("invalid-result-value");
    const range = rangeOf(r.range);
    if (!range.ok) return range;
    const name = r.name.trim().replace(/\s+/g, " ");
    const unit = r.unit.trim();
    const key = labKey(name, unit);
    if (seen.has(key)) return err("duplicate-result");
    seen.add(key);
    out.push(Object.freeze({ name, value: r.value, ...(r.bound === undefined ? {} : { bound: r.bound }), unit, ...(range.value === undefined ? {} : { range: range.value }) }));
  }
  return ok(Object.freeze(out));
}

export function createHealthMeasure(input: HealthMeasureInput): Result<HealthMeasure, HealthMeasureError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (!isIsoDate(input.day)) return err("invalid-day");
  if (input.time !== undefined && (typeof input.time !== "string" || !CLOCK.test(input.time))) return err("invalid-time");
  const note = input.note?.trim() ?? "";
  if (note.length > MAX_HEALTH_NOTE) return err("invalid-note");
  const attachment = input.attachment?.trim() ?? "";
  if (attachment.length > MAX_HEALTH_ATTACHMENT) return err("invalid-attachment");
  const common = {
    id: input.id,
    day: input.day,
    ...(input.time === undefined ? {} : { time: input.time }),
    ...(note === "" ? {} : { note }),
    ...(attachment === "" ? {} : { attachment }),
    provenance: "measured" as const,
    source: "user" as const,
  };
  switch (input.kind) {
    case "pressure": {
      if (!between(input.systolic, 40, 300) || !between(input.diastolic, 20, 200)) return err("invalid-pressure");
      if (input.diastolic >= input.systolic) return err("diastolic-not-below");
      if (input.pulse !== undefined && !between(input.pulse, 20, 250)) return err("invalid-pulse");
      const systolicRange = rangeOf(input.systolicRange);
      if (!systolicRange.ok) return systolicRange;
      const diastolicRange = rangeOf(input.diastolicRange);
      if (!diastolicRange.ok) return diastolicRange;
      return ok(
        Object.freeze({
          ...common,
          kind: "pressure",
          systolic: input.systolic,
          diastolic: input.diastolic,
          ...(input.pulse === undefined ? {} : { pulse: input.pulse }),
          ...(systolicRange.value === undefined ? {} : { systolicRange: systolicRange.value }),
          ...(diastolicRange.value === undefined ? {} : { diastolicRange: diastolicRange.value }),
        }),
      );
    }
    case "glucose": {
      if (!GLUCOSE_UNITS.includes(input.unit)) return err("invalid-unit");
      if (!GLUCOSE_MOMENTS.includes(input.moment)) return err("invalid-moment");
      // The two windows are the same concentrations: an everyday number typed with the other unit falls outside (95 mmol/L, 5 mg/dL).
      if (!(input.unit === "mg/dL" ? between(input.value, 10, 1100) : between(input.value, 0.5, 60))) return err("invalid-glucose");
      const range = rangeOf(input.range);
      if (!range.ok) return range;
      return ok(Object.freeze({ ...common, kind: "glucose", value: input.value, unit: input.unit, moment: input.moment, ...(range.value === undefined ? {} : { range: range.value }) }));
    }
    case "labs": {
      const results = resultsOf(input.results);
      return results.ok ? ok(Object.freeze({ ...common, kind: "labs", results: results.value })) : results;
    }
  }
}

/** Where a value sits against the range that came with it. The ends belong to the range. */
export type RangePlace = "inside" | "below" | "above";

/** `null` when there is no range, or when «< x» / «> x» does not settle it: nothing is guessed. */
export function rangePlace(value: number, range: ReferenceRange | undefined, bound?: "below" | "above"): RangePlace | null {
  if (range === undefined || (range.low === undefined && range.high === undefined)) return null;
  const { low, high } = range;
  if (bound === undefined) return low !== undefined && value < low ? "below" : high !== undefined && value > high ? "above" : "inside";
  if (bound === "below") {
    // The true value is somewhere under `value`.
    if (low !== undefined) return value <= low ? "below" : null;
    return high !== undefined && value <= high ? "inside" : null;
  }
  if (high !== undefined) return value >= high ? "above" : null;
  return low !== undefined && value >= low ? "inside" : null;
}

/** Newest first; within a day the latest time first, a measure without a time after the timed ones, then the id so the order is stable. */
export function sortHealth<T extends HealthMeasure>(measures: readonly T[]): readonly T[] {
  return [...measures].sort((a, b) => (a.day === b.day ? (b.time ?? "").localeCompare(a.time ?? "") || (a.id < b.id ? -1 : 1) : a.day < b.day ? 1 : -1));
}

/** One number per day: with several readings the arithmetic mean of the day, and how many it rests on. */
export type HealthPoint = Readonly<{ day: IsoDate; value: number; readings: number }>;

/** Plain means by day, oldest first. Days without a reading are absent, never zero. */
export function dailyMeans(readings: readonly Readonly<{ day: IsoDate; value: number }>[]): readonly HealthPoint[] {
  const days = new Map<IsoDate, { sum: number; n: number }>();
  for (const r of readings) {
    const d = days.get(r.day) ?? { sum: 0, n: 0 };
    days.set(r.day, { sum: d.sum + r.value, n: d.n + 1 });
  }
  return [...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, d]) => Object.freeze({ day, value: d.sum / d.n, readings: d.n }));
}

/** One test followed over the panels: name and unit as written the last time, every result oldest first. */
export type LabSeries = Readonly<{ key: string; name: string; unit: string; points: readonly Readonly<{ day: IsoDate; panelId: string; result: LabResult }>[] }>;

/** The tests of all panels, in alphabetical order. */
export function labSeries(panels: readonly LabPanel[]): readonly LabSeries[] {
  const series = new Map<string, { name: string; unit: string; points: { day: IsoDate; panelId: string; result: LabResult }[] }>();
  for (const panel of [...sortHealth(panels)].reverse()) {
    for (const result of panel.results) {
      const key = labKey(result.name, result.unit);
      const s = series.get(key) ?? { name: result.name, unit: result.unit, points: [] };
      s.name = result.name;
      s.unit = result.unit;
      s.points.push({ day: panel.day, panelId: panel.id, result });
      series.set(key, s);
    }
  }
  return [...series].map(([key, s]) => Object.freeze({ key, ...s, points: Object.freeze(s.points) })).sort((a, b) => a.name.localeCompare(b.name) || (a.key < b.key ? -1 : 1));
}
