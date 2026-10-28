import { z } from "zod";
import { createPersonalRecord, createRecordDismissal, isIsoDate, RECORD_KINDS, type PersonalRecord, type RecordDismissal, type Result } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for personal records: `personal_records` (a record the user accepted, one per record) and
 * `record_dismissals` (a suggestion the user refused, so it is not proposed again after a reload or on another device).
 * Same rules as the other bridges: reading goes through the domain factories and ends in a one-line error, writing
 * emits only the fields this version knows, unknown fields are ignored on read. Suggestions themselves are never
 * stored: they are recomputed from the log (`suggestRecords`).
 */

const opt = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } => (value === undefined ? {} : ({ [key]: value } as { [P in K]?: V }));

// ---------------------------------------------------------------- personal records

export const PersonalRecordDataSchema = z.object({
  id: IdSchema,
  kind: z.enum(RECORD_KINDS),
  subject: z.string(),
  value: z.number(),
  unit: z.enum(["reps", "kg", "s", "m"]),
  day: z.string(),
  context: z.string().optional(),
  activityId: IdSchema.optional(),
});

export function personalRecordToData(r: PersonalRecord): Json {
  return {
    id: r.id,
    kind: r.kind,
    subject: r.subject,
    value: r.value,
    unit: r.unit,
    day: r.day,
    ...(r.context === undefined ? {} : { context: r.context }),
    ...(r.activityId === undefined ? {} : { activityId: r.activityId }),
  };
}

export function personalRecordFromData(data: unknown): Result<PersonalRecord, string> {
  const parsed = parseWith(PersonalRecordDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (!isIsoDate(raw.day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
  const made = createPersonalRecord({
    id: raw.id,
    kind: raw.kind,
    subject: raw.subject,
    value: raw.value,
    unit: raw.unit,
    day: raw.day,
    ...opt("context", raw.context),
    ...opt("activityId", raw.activityId),
  });
  return made.ok ? made : fail("personal record", made.error);
}

// ---------------------------------------------------------------- record dismissals

export const RecordDismissalDataSchema = z.object({
  id: IdSchema,
  subject: z.string(),
  kind: z.enum(RECORD_KINDS),
  value: z.number(),
});

export function recordDismissalToData(d: RecordDismissal): Json {
  return { id: d.id, subject: d.subject, kind: d.kind, value: d.value };
}

export function recordDismissalFromData(data: unknown): Result<RecordDismissal, string> {
  const parsed = parseWith(RecordDismissalDataSchema, data);
  if (!parsed.ok) return parsed;
  const made = createRecordDismissal(parsed.value);
  return made.ok ? made : fail("record dismissal", made.error);
}

// ---------------------------------------------------------------- collection schemas

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const RECORD_COLLECTION_SCHEMAS: CollectionSchemas = {
  personal_records: viaFactory(personalRecordFromData),
  record_dismissals: viaFactory(recordDismissalFromData),
};
