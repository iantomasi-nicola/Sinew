import { z } from "zod";
import { createScaleMeasurement, err, isIsoDate, NON_STANDARD_REASONS, ok, type IsoDate, type Result, type ScaleMeasurement } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas, StoredRecord } from "./record";

/**
 * The bridges of the smart scale (SNW-902).
 *
 * `scale_measurements`: one record per weighing with the RAW numbers the scale broadcast (weight, impedance at 50 and 250 kHz,
 * heart rate), the minute and whether it was taken under the weighing protocol (SCI-BC-02). Reading goes through
 * `createScaleMeasurement`, so a broken record (impedance 0, minute 1440, unreal date) is set aside with a one-line reason.
 * The origin is always a measurement: `provenance: "measured"` is written for the reader of an export and refused if it says
 * anything else. Nothing derived (fat, lean mass, water) is ever stored here: estimates are computed when shown, so a better
 * formula never leaves old numbers behind.
 *
 * `body_composition_settings`: ONE record under a fixed id with the person's switch for the body-composition estimate
 * (off when absent) and an optional external reference (DXA, skinfolds…) to compare the estimate with.
 */

export const SCALE_MEASUREMENTS_COLLECTION = "scale_measurements";

export const ScaleMeasurementDataSchema = z.object({
  id: IdSchema,
  day: z.string(),
  minuteOfDay: z.number(),
  weightKg: z.number(),
  impedance50kHzOhm: z.number().optional(),
  impedance250kHzOhm: z.number().optional(),
  heartRateBpm: z.number().optional(),
  standard: z.boolean(),
  nonStandardReason: z.enum(NON_STANDARD_REASONS).optional(),
  note: z.string().optional(),
  deviceModel: z.string().optional(),
  firmwareSmoothed: z.boolean().optional(),
  provenance: z.literal("measured").optional(),
});

export function scaleMeasurementToData(m: ScaleMeasurement): Json {
  return {
    id: m.id,
    day: m.day,
    minuteOfDay: m.minuteOfDay,
    weightKg: m.weightKg,
    ...(m.impedance50kHzOhm === undefined ? {} : { impedance50kHzOhm: m.impedance50kHzOhm }),
    ...(m.impedance250kHzOhm === undefined ? {} : { impedance250kHzOhm: m.impedance250kHzOhm }),
    ...(m.heartRateBpm === undefined ? {} : { heartRateBpm: m.heartRateBpm }),
    standard: m.standard,
    ...(m.nonStandardReason === undefined ? {} : { nonStandardReason: m.nonStandardReason }),
    ...(m.note === undefined ? {} : { note: m.note }),
    ...(m.deviceModel === undefined ? {} : { deviceModel: m.deviceModel }),
    ...(m.firmwareSmoothed === undefined ? {} : { firmwareSmoothed: m.firmwareSmoothed }),
    provenance: "measured",
  };
}

export function scaleMeasurementFromData(data: unknown): Result<ScaleMeasurement, string> {
  const parsed = parseWith(ScaleMeasurementDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (!isIsoDate(raw.day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
  const made = createScaleMeasurement({
    id: raw.id,
    day: raw.day,
    minuteOfDay: raw.minuteOfDay,
    weightKg: raw.weightKg,
    impedance50kHzOhm: raw.impedance50kHzOhm,
    impedance250kHzOhm: raw.impedance250kHzOhm,
    heartRateBpm: raw.heartRateBpm,
    standard: raw.standard,
    nonStandardReason: raw.nonStandardReason,
    note: raw.note,
    deviceModel: raw.deviceModel,
    firmwareSmoothed: raw.firmwareSmoothed,
  });
  return made.ok ? made : fail("scale measurement", made.error);
}

// ---------------------------------------------------------------- the person's body-composition settings

export const BODY_COMPOSITION_SETTINGS_COLLECTION = "body_composition_settings";
/** The id of the one record. Fixed forever. */
export const BODY_COMPOSITION_SETTINGS_ID = "5e1f0000-0000-4000-8000-0000000000bc";

export const REFERENCE_METHODS = ["dxa", "skinfolds", "plethysmography", "other"] as const;
export type ReferenceMethod = (typeof REFERENCE_METHODS)[number];
/** Bounds of a body-fat percentage a person can type: a typing guard, not a statement about bodies. */
export const REFERENCE_BODY_FAT_RANGE = Object.freeze({ min: 2, max: 70 });

export type BodyCompositionReference = Readonly<{ day: IsoDate; bodyFatPercent: number; method: ReferenceMethod }>;

export type BodyCompositionSettings = Readonly<{
  /** The person turned the estimate on. Absent record = off. */
  estimateEnabled: boolean;
  reference?: BodyCompositionReference;
}>;

export const BodyCompositionSettingsDataSchema = z.object({
  estimateEnabled: z.boolean(),
  reference: z.object({ day: z.string(), bodyFatPercent: z.number(), method: z.enum(REFERENCE_METHODS) }).optional(),
});

/** Reads and checks the settings from record data or from a form: the same schema guards both directions. */
export function bodyCompositionSettingsFromData(data: unknown): Result<BodyCompositionSettings, string> {
  const parsed = parseWith(BodyCompositionSettingsDataSchema, data);
  if (!parsed.ok) return parsed;
  const { estimateEnabled, reference } = parsed.value;
  if (reference === undefined) return ok({ estimateEnabled });
  if (!isIsoDate(reference.day)) return err("reference.day: not a real calendar date (YYYY-MM-DD)");
  const bf = reference.bodyFatPercent;
  if (!Number.isFinite(bf) || bf < REFERENCE_BODY_FAT_RANGE.min || bf > REFERENCE_BODY_FAT_RANGE.max) {
    return err(`reference.bodyFatPercent: must be between ${String(REFERENCE_BODY_FAT_RANGE.min)} and ${String(REFERENCE_BODY_FAT_RANGE.max)}`);
  }
  return ok({ estimateEnabled, reference: { day: reference.day, bodyFatPercent: bf, method: reference.method } });
}

export function bodyCompositionSettingsToData(settings: BodyCompositionSettings): Json {
  return {
    estimateEnabled: settings.estimateEnabled,
    ...(settings.reference === undefined ? {} : { reference: { ...settings.reference } }),
  };
}

export type BodyCompositionSettingsLookup =
  | { readonly status: "missing" }
  | { readonly status: "invalid"; readonly reason: string }
  | { readonly status: "ok"; readonly settings: BodyCompositionSettings };

/** The live record under the fixed id. A deleted one is `missing`; one the schema refuses is `invalid` (left as it is). */
export function findBodyCompositionSettings(records: readonly StoredRecord[]): BodyCompositionSettingsLookup {
  const record = records.find((r) => r.collection === BODY_COMPOSITION_SETTINGS_COLLECTION && r.id === BODY_COMPOSITION_SETTINGS_ID);
  if (record === undefined || record.deleted) return { status: "missing" };
  const read = bodyCompositionSettingsFromData(record.data);
  return read.ok ? { status: "ok", settings: read.value } : { status: "invalid", reason: read.error };
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const SCALE_COLLECTION_SCHEMAS: CollectionSchemas = {
  [SCALE_MEASUREMENTS_COLLECTION]: viaFactory(scaleMeasurementFromData),
  [BODY_COMPOSITION_SETTINGS_COLLECTION]: viaFactory(bodyCompositionSettingsFromData),
};
