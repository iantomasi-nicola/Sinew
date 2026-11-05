import type { Json, StoredRecord } from "@sinew/data";
import { isIsoDate, type IsoDate } from "@sinew/domain";
import { z } from "zod";

/**
 * «Today I record nothing» (SNW-102): a day the person declared as skipped. It is a statement, not a measurement: it
 * never becomes a weight of 0 nor a gap to chase, and it is undone by removing the record. `@sinew/data` has no bridge
 * for it yet, so this screen owns the small collection (one record per day, validated here with Zod), like the profile.
 */
export const CHECKIN_SKIPS = "checkin_skips";

export const SkipSchema = z.object({ day: z.string().refine(isIsoDate, "not a real calendar date (YYYY-MM-DD)") });

export interface SkippedDay {
  readonly id: string;
  readonly day: IsoDate;
}

export function skipToData(day: IsoDate): Json {
  return { day };
}

/** The skipped days; a record that does not pass the schema is counted, never silently dropped. */
export function readSkips(records: readonly StoredRecord[]): { readonly skips: ReadonlyMap<IsoDate, SkippedDay>; readonly rejected: number } {
  const skips = new Map<IsoDate, SkippedDay>();
  let rejected = 0;
  for (const record of records) {
    const parsed = SkipSchema.safeParse(record.data);
    if (parsed.success && isIsoDate(parsed.data.day)) skips.set(parsed.data.day, { id: record.id, day: parsed.data.day });
    else rejected += 1;
  }
  return { skips, rejected };
}
