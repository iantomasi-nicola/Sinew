import { z } from "zod";
import { createJournalEntry, createSorenessDay, isIsoDate, soreGroups, type JournalEntry, type Result, type SorenessDay } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import { nameUuid } from "./name-uuid";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for the lifestyle records: `journal_entries` (a free note of a day with tags, many per day) and `soreness_days`
 * (the muscle soreness the person reported for ONE day, one record per day: its presence means «answered», an empty `groups`
 * means «not sore anywhere»). Same rules as the other bridges: reading goes through the domain factories and ends in a
 * one-line error, writing emits only the fields this version knows, unknown fields are ignored on read.
 */

export const JournalEntryDataSchema = z.object({
  id: IdSchema,
  day: z.string(),
  time: z.string().nullish().transform((v) => v ?? undefined),
  text: z.string(),
  tags: z.array(z.string()).nullish().transform((v) => v ?? []),
});

export function journalEntryToData(e: JournalEntry): Json {
  return { id: e.id, day: e.day, ...(e.time === undefined ? {} : { time: e.time }), text: e.text, tags: [...e.tags] };
}

export function journalEntryFromData(data: unknown): Result<JournalEntry, string> {
  const parsed = parseWith(JournalEntryDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (!isIsoDate(raw.day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
  const made = createJournalEntry({ id: raw.id, day: raw.day, text: raw.text, tags: raw.tags, ...(raw.time === undefined ? {} : { time: raw.time }) });
  return made.ok ? made : fail("journal entry", made.error);
}

export const SorenessDayDataSchema = z.object({
  id: IdSchema,
  day: z.string(),
  groups: z.record(z.string(), z.number()).nullish().transform((v) => v ?? {}),
  /** The old overall 0..10 reading moved from the Check-in (SNW-2806). */
  overall: z.number().nullish().transform((v) => v ?? undefined),
  /** Written only when `false`: the day holds an overall reading and no answer by group. Absent = answered by group (every record before the move). */
  groupsKnown: z.boolean().nullish().transform((v) => v ?? true),
});

/** Namespace of the ids derived for one-per-day answers. Fixed forever: changing it would change every id. */
export const LIFESTYLE_NAMESPACE = "c7d2e9a4-3b15-4f86-9a0d-61e8b4f27c35";

/** One soreness answer per day, whatever the device (and the importer from the old Engine): everyone writes the same record. */
export const sorenessIdFor = (day: string): string => nameUuid(LIFESTYLE_NAMESPACE, `soreness:${day}`);

export function sorenessDayToData(s: SorenessDay): Json {
  return {
    id: s.id,
    day: s.day,
    groups: Object.fromEntries(soreGroups(s).map((g) => [g.group, g.level])),
    ...(s.overall === undefined ? {} : { overall: s.overall }),
    ...(s.groupsKnown ? {} : { groupsKnown: false }),
  };
}

export function sorenessDayFromData(data: unknown): Result<SorenessDay, string> {
  const parsed = parseWith(SorenessDayDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (!isIsoDate(raw.day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
  const made = createSorenessDay({ id: raw.id, day: raw.day, groups: raw.groups, groupsKnown: raw.groupsKnown, ...(raw.overall === undefined ? {} : { overall: raw.overall }) });
  return made.ok ? made : fail("soreness day", made.error);
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const LIFESTYLE_COLLECTION_SCHEMAS: CollectionSchemas = {
  journal_entries: viaFactory(journalEntryFromData),
  soreness_days: viaFactory(sorenessDayFromData),
};
