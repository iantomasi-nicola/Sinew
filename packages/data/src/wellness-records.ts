import { z } from "zod";
import { createDailyWellness, isIsoDate, WELLNESS_FIELDS, type DailyWellness, type DailyWellnessInput, type HrvMethod, type Result, type WellnessField, type WellnessReading, type WellnessReadingInput, type WellnessSource } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for the daily check-in data besides the weight (`daily_wellness`): ONE record per day, every field
 * optional (a field that is absent was not recorded; `null` is read as absent, never as 0). Reading goes through
 * `createDailyWellness`, so a record that breaks its rules is set aside on its own with a one-line error; unknown
 * fields are ignored. Units are in the field names (minutes, millilitres). The provenance is not stored: it follows
 * from the source, so the two can never disagree.
 */

const nullable = <T extends z.ZodType>(schema: T) => schema.nullish().transform((v) => v ?? undefined);

const AlternativeDataSchema = z.object({ value: z.number(), source: z.string(), method: nullable(z.string()) });
const ReadingDataSchema = z.object({
  value: z.number(),
  source: z.string(),
  method: nullable(z.string()),
  alternative: nullable(AlternativeDataSchema),
});

export const DailyWellnessDataSchema = z.object({
  id: IdSchema,
  day: z.string(),
  restingHeartRate: nullable(ReadingDataSchema),
  hrv: nullable(ReadingDataSchema),
  sleepMinutes: nullable(ReadingDataSchema),
  waterMl: nullable(ReadingDataSchema),
  doms: nullable(ReadingDataSchema),
  mood: nullable(ReadingDataSchema),
  energy: nullable(ReadingDataSchema),
  stress: nullable(ReadingDataSchema),
  productivity: nullable(ReadingDataSchema),
  sleepQuality: nullable(ReadingDataSchema),
  note: nullable(z.string()),
});

const readingToData = (r: WellnessReading): Json => ({
  value: r.value,
  source: r.source,
  ...(r.method === undefined ? {} : { method: r.method }),
  ...(r.alternative === undefined
    ? {}
    : { alternative: { value: r.alternative.value, source: r.alternative.source, ...(r.alternative.method === undefined ? {} : { method: r.alternative.method }) } }),
});

export function dailyWellnessToData(w: DailyWellness): Json {
  const out: { [key: string]: Json } = { id: w.id, day: w.day };
  for (const field of WELLNESS_FIELDS) {
    const reading = w[field];
    if (reading !== undefined) out[field] = readingToData(reading);
  }
  if (w.note !== undefined) out["note"] = w.note;
  return out;
}

type ReadingData = z.infer<typeof ReadingDataSchema>;

function readingInput(raw: ReadingData): WellnessReadingInput {
  return {
    value: raw.value,
    source: raw.source as WellnessSource,
    ...(raw.method === undefined ? {} : { method: raw.method as HrvMethod }),
    ...(raw.alternative === undefined
      ? {}
      : { alternative: { value: raw.alternative.value, source: raw.alternative.source as WellnessSource, ...(raw.alternative.method === undefined ? {} : { method: raw.alternative.method as HrvMethod }) } }),
  };
}

export function dailyWellnessFromData(data: unknown): Result<DailyWellness, string> {
  const parsed = parseWith(DailyWellnessDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (!isIsoDate(raw.day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
  const readings: { [F in WellnessField]?: WellnessReadingInput } = {};
  for (const field of WELLNESS_FIELDS) {
    const given = raw[field];
    if (given !== undefined) readings[field] = readingInput(given);
  }
  const input: DailyWellnessInput = { id: raw.id, day: raw.day, ...readings, ...(raw.note === undefined ? {} : { note: raw.note }) };
  const made = createDailyWellness(input);
  return made.ok ? made : fail("daily wellness", made.error);
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const WELLNESS_COLLECTION_SCHEMAS: CollectionSchemas = {
  daily_wellness: viaFactory(dailyWellnessFromData),
};
