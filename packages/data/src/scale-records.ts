import { z } from "zod";
import { createScaleMeasurement, err, isIsoDate, NON_STANDARD_REASONS, ok, type IsoDate, type Result, type ScaleMeasurement } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas, StoredRecord } from "./record";

/**
 * The bridges of the smart scale (SNW-902).
 *
 * `scale_measurements`: one record per weighing with the RAW numbers the scale broadcast (weight, impedance at 50 and 250 kHz), the minute and whether it was taken under the weighing protocol (SCI-BC-02). Reading goes through
 * `createScaleMeasurement`, so a broken record (impedance 0, minute 1440, unreal date) is set aside with a one-line reason.
 * The origin is always a measurement: `provenance: "measured"` is written for the reader of an export and refused if it says
 * anything else. Nothing derived (fat, lean mass, water) is ever stored here: estimates are computed when shown, so a better
 * formula never leaves old numbers behind.
 *
 * `body_composition_settings`: ONE record under a fixed id with the person's switch for the body-composition estimate
 * (off when absent) and the external body-fat references over time (DXA, skinfolds, the Xiaomi app, other) the estimate is calibrated with (SCI-BC-05).
 */

export const SCALE_MEASUREMENTS_COLLECTION = "scale_measurements";

export const ScaleMeasurementDataSchema = z.object({
  id: IdSchema,
  day: z.string(),
  minuteOfDay: z.number(),
  weightKg: z.number(),
  impedance50kHzOhm: z.number().optional(),
  impedance250kHzOhm: z.number().optional(),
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

export const REFERENCE_SOURCES = ["dxa", "skinfold", "xiaomi_app", "other"] as const;
export type ReferenceSource = (typeof REFERENCE_SOURCES)[number];
/** Bounds of a body-fat percentage a person can type: a typing guard, not a statement about bodies. */
export const REFERENCE_BODY_FAT_RANGE = Object.freeze({ min: 2, max: 70 });
/** Most references one record holds (a few a year; the cap keeps the record small and a runaway import out). */
export const MAX_REFERENCES = 60;
/**
 * Current version of the stored settings (SCI-BC-05). Version 3 holds only the switch: every reference is a record of its own in
 * `body_composition_references` (SNW-1302), so two devices adding one each offline no longer overwrite each other. Version 1 (ONE
 * `reference` with `method`) and version 2 (a `references` list) are still read, and their references are migrated into records by the app.
 */
export const BODY_COMPOSITION_SETTINGS_VERSION = 3;
/** The id the single reference of a version 1 record gets when read: fixed, so two devices migrating it agree. */
export const LEGACY_REFERENCE_ID = "5e1f0000-0000-4000-8000-0000000000b1";

export type BodyCompositionReference = Readonly<{ id: string; day: IsoDate; bodyFatPercent: number; source: ReferenceSource }>;

export type BodyCompositionSettings = Readonly<{
  /** The person turned the estimate on. Absent record = off. */
  estimateEnabled: boolean;
  /** References an OLDER record (version 1 or 2) still holds, waiting to be migrated into their own records; always empty in version 3. */
  references: readonly BodyCompositionReference[];
}>;

const ReferenceV2Schema = z.object({ id: IdSchema, day: z.string(), bodyFatPercent: z.number(), source: z.enum(REFERENCE_SOURCES) });
const SettingsV2Schema = z.object({ version: z.literal(2), estimateEnabled: z.boolean(), references: z.array(ReferenceV2Schema).max(MAX_REFERENCES) });
const SettingsV3Schema = z.object({ version: z.literal(BODY_COMPOSITION_SETTINGS_VERSION), estimateEnabled: z.boolean() });
const SettingsV1Schema = z.object({
  estimateEnabled: z.boolean(),
  reference: z.object({ day: z.string(), bodyFatPercent: z.number(), method: z.enum(["dxa", "skinfolds", "other"]) }).optional(),
});
export const BodyCompositionSettingsDataSchema = SettingsV3Schema;
/** A record with a `version` key is read as that version ONLY (an unknown or broken one is refused, never read as the old shape). */
const hasVersion = (data: unknown): boolean => typeof data === "object" && data !== null && "version" in data;

const V1_SOURCE = { dxa: "dxa", skinfolds: "skinfold", other: "other" } as const;

function checkedReference(raw: { id: string; day: string; bodyFatPercent: number; source: ReferenceSource }, at: string): Result<BodyCompositionReference, string> {
  if (!isIsoDate(raw.day)) return err(`${at}.day: not a real calendar date (YYYY-MM-DD)`);
  const bf = raw.bodyFatPercent;
  if (!Number.isFinite(bf) || bf < REFERENCE_BODY_FAT_RANGE.min || bf > REFERENCE_BODY_FAT_RANGE.max) {
    return err(`${at}.bodyFatPercent: must be between ${String(REFERENCE_BODY_FAT_RANGE.min)} and ${String(REFERENCE_BODY_FAT_RANGE.max)}`);
  }
  return ok({ id: raw.id, day: raw.day, bodyFatPercent: bf, source: raw.source });
}

/**
 * Reads and checks the settings from record data or from a form: the same schema guards both directions.
 * A version 1 record (one `reference` with `method`, `skinfolds` spelled with an s) is read as one reference under LEGACY_REFERENCE_ID:
 * nothing is rewritten on read, the next save stores version 2.
 */
export function bodyCompositionSettingsFromData(data: unknown): Result<BodyCompositionSettings, string> {
  let value: { estimateEnabled: boolean };
  let incoming: readonly { id: string; day: string; bodyFatPercent: number; source: ReferenceSource }[];
  if (hasVersion(data)) {
    const version = (data as { version: unknown }).version;
    if (version === BODY_COMPOSITION_SETTINGS_VERSION) {
      const parsed = parseWith(SettingsV3Schema, data);
      if (!parsed.ok) return parsed;
      return ok({ estimateEnabled: parsed.value.estimateEnabled, references: [] });
    }
    const parsed = parseWith(SettingsV2Schema, data);
    if (!parsed.ok) return parsed;
    value = parsed.value;
    incoming = parsed.value.references;
  } else {
    const parsed = parseWith(SettingsV1Schema, data);
    if (!parsed.ok) return parsed;
    value = parsed.value;
    const old = parsed.value.reference;
    incoming = old === undefined ? [] : [{ id: LEGACY_REFERENCE_ID, day: old.day, bodyFatPercent: old.bodyFatPercent, source: V1_SOURCE[old.method] }];
  }
  const references: BodyCompositionReference[] = [];
  for (const [i, raw] of incoming.entries()) {
    if (references.some((r) => r.id === raw.id)) return err(`references.${String(i)}.id: duplicated`);
    const checked = checkedReference(raw, `references.${String(i)}`);
    if (!checked.ok) return checked;
    references.push(checked.value);
  }
  return ok({ estimateEnabled: value.estimateEnabled, references });
}

/** Always version 3: the references are not written here. Save an older record's references as their own records BEFORE writing this. */
export function bodyCompositionSettingsToData(settings: Pick<BodyCompositionSettings, "estimateEnabled">): Json {
  return { version: BODY_COMPOSITION_SETTINGS_VERSION, estimateEnabled: settings.estimateEnabled };
}

// ---------------------------------------------------------------- one external reference = one record (SNW-1302)

export const BODY_COMPOSITION_REFERENCES_COLLECTION = "body_composition_references";

export const BodyCompositionReferenceDataSchema = ReferenceV2Schema;

export function bodyCompositionReferenceToData(r: BodyCompositionReference): Json {
  return { id: r.id, day: r.day, bodyFatPercent: r.bodyFatPercent, source: r.source };
}

export function bodyCompositionReferenceFromData(data: unknown): Result<BodyCompositionReference, string> {
  const parsed = parseWith(BodyCompositionReferenceDataSchema, data);
  if (!parsed.ok) return parsed;
  return checkedReference(parsed.value, "reference");
}

/**
 * Every reference the person has: the live records of `body_composition_references`, plus the ones an older settings record still holds
 * that no record has yet (by id). A record that was deleted (a tombstone) keeps its id out of the older list too, so a deleted reference
 * does not come back from the old record. Unreadable records are skipped here (the write gate already refuses them). Order: as stored.
 */
export function findBodyCompositionReferences(settingsRecords: readonly StoredRecord[], referenceRecords: readonly StoredRecord[]): readonly BodyCompositionReference[] {
  const own = referenceRecords.filter((r) => r.collection === BODY_COMPOSITION_REFERENCES_COLLECTION);
  const known = new Set(own.map((r) => r.id));
  const out: BodyCompositionReference[] = [];
  for (const record of own) {
    if (record.deleted) continue;
    const read = bodyCompositionReferenceFromData(record.data);
    if (read.ok) out.push(read.value);
  }
  const legacy = findBodyCompositionSettings(settingsRecords);
  if (legacy.status === "ok") for (const r of legacy.settings.references) if (!known.has(r.id)) out.push(r);
  return out;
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
  [BODY_COMPOSITION_REFERENCES_COLLECTION]: viaFactory(bodyCompositionReferenceFromData),
};
