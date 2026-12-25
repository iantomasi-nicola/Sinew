import { dailyWellnessToData, journalEntryToData, nameUuid, putRecord, removeRecord, sorenessDayToData, type DataContext } from "@sinew/data";
import {
  createDailyWellness,
  createJournalEntry,
  createSorenessDay,
  err,
  ok,
  WELLNESS_FIELDS,
  type DailyWellnessInput,
  type IsoDate,
  type JournalEntry,
  type JournalEntryInput,
  type Result,
  type SorenessDay,
  type WellnessField,
} from "@sinew/domain";
import { carry, readWellness, WELLNESS } from "../checkin/wellness";
import { JOURNAL, readSorenessDays, SORENESS } from "./data";

/** Namespace of the ids derived here. Fixed forever: changing it would change every id. */
export const LIFESTYLE_NAMESPACE = "c7d2e9a4-3b15-4f86-9a0d-61e8b4f27c35";

/** One soreness answer per day, whatever the device: two devices answering the same day write the same record. */
export const sorenessIdFor = (day: IsoDate): string => nameUuid(LIFESTYLE_NAMESPACE, `soreness:${day}`);
/** The wellness record of a day when none exists yet (the Check-in reuses whatever record is already there). */
const wellnessIdFor = (day: IsoDate): string => nameUuid(LIFESTYLE_NAMESPACE, `wellness:${day}`);

const reason = (error: { readonly code: string; readonly reason?: string }): string => (error.code === "invalid-record" && error.reason !== undefined ? error.reason : error.code);

/** Create or replace a note. The id is new for a new note and stays for an edit. */
export async function saveJournal(ctx: DataContext, input: JournalEntryInput): Promise<Result<JournalEntry, string>> {
  const made = createJournalEntry(input);
  if (!made.ok) return err(made.error);
  const written = await putRecord(ctx, { collection: JOURNAL, id: made.value.id }, journalEntryToData(made.value));
  return written.ok ? ok(made.value) : err(reason(written.error));
}

export async function deleteJournal(ctx: DataContext, id: string): Promise<Result<true, string>> {
  const gone = await removeRecord(ctx, { collection: JOURNAL, id });
  return gone.ok ? ok(true) : err(reason(gone.error));
}

type SorenessWrite = Readonly<{ groups: SorenessDay["groups"]; groupsKnown: boolean; overall?: number }>;

/** The day's record as it is now, or `undefined`: what a write must keep (the id, the old overall reading) when it changes only one part. */
async function sorenessOf(ctx: DataContext, day: IsoDate): Promise<SorenessDay | undefined> {
  return readSorenessDays((await ctx.store.list(SORENESS)).filter((r) => !r.deleted)).days.get(day);
}

async function writeSoreness(ctx: DataContext, day: IsoDate, before: SorenessDay | undefined, next: SorenessWrite | null): Promise<Result<true, string>> {
  const id = before?.id ?? sorenessIdFor(day);
  if (next === null) {
    if (before === undefined) return ok(true);
    const gone = await removeRecord(ctx, { collection: SORENESS, id });
    return gone.ok ? ok(true) : err(reason(gone.error));
  }
  const made = createSorenessDay({ id, day, groups: next.groups, groupsKnown: next.groupsKnown, ...(next.overall === undefined ? {} : { overall: next.overall }) });
  if (!made.ok) return err(made.error);
  const written = await putRecord(ctx, { collection: SORENESS, id }, sorenessDayToData(made.value));
  return written.ok ? ok(true) : err(reason(written.error));
}

/**
 * Write the soreness of a day (`{}` = not sore anywhere). With `null` the answer by group is taken back: the day becomes «not recorded» again,
 * except that an old overall reading moved here from the Check-in (SNW-2806) is never dropped by this: the day then goes back to holding only it.
 */
export async function saveSoreness(ctx: DataContext, day: IsoDate, groups: SorenessDay["groups"] | null): Promise<Result<true, string>> {
  const before = await sorenessOf(ctx, day);
  const overall = before?.overall;
  if (groups === null) return writeSoreness(ctx, day, before, overall === undefined ? null : { groups: {}, groupsKnown: false, overall });
  return writeSoreness(ctx, day, before, { groups, groupsKnown: true, ...(overall === undefined ? {} : { overall }) });
}

/** Set (or clear with `null`) the old overall reading of a day, leaving the groups as they are. Used only by the move from the Check-in and its way back. */
export async function setOverallSoreness(ctx: DataContext, day: IsoDate, overall: number | null): Promise<Result<true, string>> {
  const before = await sorenessOf(ctx, day);
  if (overall === null) {
    if (before === undefined || before.overall === undefined) return ok(true);
    return writeSoreness(ctx, day, before, before.groupsKnown ? { groups: before.groups, groupsKnown: true } : null);
  }
  return writeSoreness(ctx, day, before, { groups: before?.groups ?? {}, groupsKnown: before?.groupsKnown ?? false, overall });
}

/**
 * Set (or clear with `null`) ONE feeling of a day — mood, energy, stress or perceived sleep — on the day's wellness record, which is the same
 * record the Check-in uses. Everything else on it (measured sleep, HRV, water, DOMS, the note, alternatives) is carried over untouched.
 */
export async function setFeeling(ctx: DataContext, day: IsoDate, field: WellnessField, value: number | null): Promise<Result<true, string>> {
  const rows = (await ctx.store.list(WELLNESS)).filter((r) => !r.deleted);
  const before = readWellness(rows).byDay.get(day);
  const id = before?.id ?? wellnessIdFor(day);
  const readings: { [F in WellnessField]?: NonNullable<DailyWellnessInput[F]> } = {};
  for (const f of WELLNESS_FIELDS) {
    const kept = before?.[f];
    if (f === field) {
      if (value !== null) readings[f] = { value, source: "user" };
    } else if (kept !== undefined) readings[f] = carry(kept);
  }
  const made = createDailyWellness({ id, day, ...readings, ...(before?.note === undefined ? {} : { note: before.note }) });
  if (!made.ok) return err(made.error);
  const empty = WELLNESS_FIELDS.every((f) => made.value[f] === undefined) && made.value.note === undefined;
  if (empty) {
    if (before === undefined) return ok(true);
    const gone = await removeRecord(ctx, { collection: WELLNESS, id });
    return gone.ok ? ok(true) : err(reason(gone.error));
  }
  const written = await putRecord(ctx, { collection: WELLNESS, id }, dailyWellnessToData(made.value));
  return written.ok ? ok(true) : err(reason(written.error));
}
