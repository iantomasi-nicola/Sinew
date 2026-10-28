import { z } from "zod";
import { BODY_SITES, createBodyMeasurement, isIsoDate, type BodyMeasurement, type Result } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for body measurements (`body_measurements`): one record per site and day reading.
 * Reading goes through `createBodyMeasurement`, so a record that breaks its rules (unknown site, value 0 or absurd,
 * unreal date) is set aside on its own with a one-line error; unknown fields are ignored on read.
 * The unit (centimetres) is in the field name; the origin (typed by the user, read with a tape) is fixed by the type.
 */

export const BodyMeasurementDataSchema = z.object({
  id: IdSchema,
  day: z.string(),
  site: z.enum(BODY_SITES),
  valueCm: z.number(),
  note: z.string().optional(),
});

export function bodyMeasurementToData(m: BodyMeasurement): Json {
  return {
    id: m.id,
    day: m.day,
    site: m.site,
    valueCm: m.value,
    ...(m.note === undefined ? {} : { note: m.note }),
  };
}

export function bodyMeasurementFromData(data: unknown): Result<BodyMeasurement, string> {
  const parsed = parseWith(BodyMeasurementDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (!isIsoDate(raw.day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
  const made = createBodyMeasurement({
    id: raw.id,
    day: raw.day,
    site: raw.site,
    valueCm: raw.valueCm,
    ...(raw.note === undefined ? {} : { note: raw.note }),
  });
  return made.ok ? made : fail("body measurement", made.error);
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const MEASURE_COLLECTION_SCHEMAS: CollectionSchemas = {
  body_measurements: viaFactory(bodyMeasurementFromData),
};
