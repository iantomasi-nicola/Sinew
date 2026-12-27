import { z } from "zod";
import { canRestore, createSyncedSession, keepAsOwn, mergeSession, SESSION_FIELDS, type FieldEdit, type FieldValue, type Result, type SessionEdits, type SessionField, type SyncedSession } from "@sinew/domain";
import { ActivityDataSchema, activityFromData, activityToData, dailyStepsFromData } from "./activity-records";
import { commitRecords, type DataContext, type WriteError } from "./context";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import { canonicalJson, type Json } from "./json";
import type { CollectionSchemas, RecordKey, StoredRecord } from "./record";

/**
 * A session shared with intervals.icu, as it is stored. It is the SAME `activities` record every screen reads through `activityFromData`,
 * with three optional fields only this bridge looks at: `name`, `edits` (the last imported value of each field the person changed) and
 * `gone` (no longer on intervals.icu, kept as the person's). A record without them reads as before, so nothing is migrated.
 *
 * `removed_activities` holds, whole, the sessions taken away because intervals.icu no longer has them: one record per session with the same
 * id, synced and exported like the others, so any device can bring one back for 30 days.
 */
export const ACTIVITIES_COLLECTION = "activities";
export const REMOVED_ACTIVITIES_COLLECTION = "removed_activities";

const Value: z.ZodType<FieldValue> = z.union([z.string(), z.number(), z.null()]);
const EditSchema = z.object({ imported: Value, incoming: Value.optional() });

export const SessionDataSchema = ActivityDataSchema.extend({
  name: z.string().optional(),
  edits: z.partialRecord(z.enum(SESSION_FIELDS), EditSchema).optional(),
  gone: z.boolean().optional(),
});

export function sessionToData(s: SyncedSession): Json {
  const edits: { [field: string]: Json } = {};
  for (const field of SESSION_FIELDS) {
    const edit = s.edits[field];
    if (edit !== undefined) edits[field] = { imported: edit.imported, ...(edit.incoming === undefined ? {} : { incoming: edit.incoming }) };
  }
  return {
    ...(activityToData(s.activity) as { readonly [key: string]: Json }),
    ...(s.name === undefined ? {} : { name: s.name }),
    ...(Object.keys(edits).length === 0 ? {} : { edits }),
    ...(s.gone === true ? { gone: true } : {}),
  };
}

export function sessionFromData(data: unknown): Result<SyncedSession, string> {
  const activity = activityFromData(data);
  if (!activity.ok) return activity;
  const parsed = parseWith(SessionDataSchema, data);
  if (!parsed.ok) return parsed;
  const edits: { [F in SessionField]?: FieldEdit } = {};
  for (const field of SESSION_FIELDS) {
    const edit = parsed.value.edits?.[field];
    if (edit !== undefined) edits[field] = { imported: edit.imported, ...(edit.incoming === undefined ? {} : { incoming: edit.incoming }) };
  }
  const made = createSyncedSession({ activity: activity.value, name: parsed.value.name, edits: edits satisfies SessionEdits, gone: parsed.value.gone });
  return made.ok ? made : fail("session", made.error);
}

// ---------------------------------------------------------------- removed sessions

export type RemovedSession = Readonly<{ session: SyncedSession; /** Epoch ms. */ removedAt: number }>;

export const RemovedSessionDataSchema = z.object({ id: IdSchema, removedAt: z.number().int().nonnegative(), session: z.unknown() });

export const removedSessionToData = (r: RemovedSession): Json => ({ id: r.session.activity.id, removedAt: r.removedAt, session: sessionToData(r.session) });

export function removedSessionFromData(data: unknown): Result<RemovedSession, string> {
  const parsed = parseWith(RemovedSessionDataSchema, data);
  if (!parsed.ok) return parsed;
  const session = sessionFromData(parsed.value.session);
  if (!session.ok) return fail("session", session.error);
  if (session.value.activity.id !== parsed.value.id) return fail("session", "id differs from the record id");
  return { ok: true, value: { session: session.value, removedAt: parsed.value.removedAt } };
}

/** Ready for `validateRecord` and `DataContext.schemas`: everything that was done (`activities`, the removed ones, the steps of a day). */
export const ACTIVITY_COLLECTION_SCHEMAS: CollectionSchemas = {
  activities: viaFactory(sessionFromData),
  removed_activities: viaFactory(removedSessionFromData),
  daily_steps: viaFactory(dailyStepsFromData),
};

// ---------------------------------------------------------------- one import

type Put = Readonly<{ key: RecordKey; data: Json }>;
export type SessionChange = Readonly<{ puts: readonly Put[]; removes: readonly RecordKey[] }>;

const live = (id: string): RecordKey => ({ collection: ACTIVITIES_COLLECTION, id });
const removed = (id: string): RecordKey => ({ collection: REMOVED_ACTIVITIES_COLLECTION, id });

export type SessionMergeResult = Readonly<{
  /** Only what is new or different. */
  puts: readonly Put[];
  /** Every session of the store after the merge, for the removals that follow. */
  sessions: readonly SyncedSession[];
}>;

/** The sessions of one read merged into the stored ones, field by field (`mergeSession`). A second identical read gives no puts. */
export function mergeSessions(stored: readonly StoredRecord[], imports: readonly Readonly<{ activity: SyncedSession["activity"]; name?: string }>[]): SessionMergeResult {
  const sessions = new Map<string, SyncedSession>();
  const before = new Map<string, Json>();
  for (const record of stored) {
    before.set(record.id, record.data);
    const made = sessionFromData(record.data);
    if (made.ok) sessions.set(record.id, made.value);
  }
  const puts: Put[] = [];
  for (const remote of imports) {
    const { id } = remote.activity;
    const merged = mergeSession(sessions.get(id) ?? null, remote);
    // Both sides passed the factories, so their fields mix without surprises; were that ever false, the stored session stays as it is.
    if (!merged.ok) continue;
    sessions.set(id, merged.value);
    const data = sessionToData(merged.value);
    const old = before.get(id);
    if (old === undefined || canonicalJson(old) !== canonicalJson(data)) puts.push({ key: live(id), data });
  }
  return { puts, sessions: [...sessions.values()] };
}

/** What a removal writes: the sessions to remove move to `removed_activities`, the person's own stay under their own name. */
export function removalChange(plan: Readonly<{ remove: readonly SyncedSession[]; keep: readonly SyncedSession[] }>, removedAt: number): SessionChange {
  return {
    puts: [
      ...plan.remove.map((session) => ({ key: removed(session.activity.id), data: removedSessionToData({ session, removedAt }) })),
      ...plan.keep.map((session) => ({ key: live(session.activity.id), data: sessionToData(keepAsOwn(session)) })),
    ],
    removes: plan.remove.map((session) => live(session.activity.id)),
  };
}

/** The removed records nobody can use any more: older than the 30 days, or whose session is here again. */
export function expiredRemovals(records: readonly StoredRecord[], liveIds: ReadonlySet<string>, now: number): readonly RecordKey[] {
  return records
    .filter((r) => {
      if (liveIds.has(r.id)) return true;
      const made = removedSessionFromData(r.data);
      return made.ok && !canRestore(made.value.removedAt, now);
    })
    .map((r) => removed(r.id));
}

export type RestoreSessionError = WriteError | Readonly<{ code: "expired" }>;

/**
 * Brings removed sessions back, in one write. They return as the person's own (`keepAsOwn`): intervals.icu still does not have them, and the next
 * read would otherwise take them away again. Ids that are already back are left alone; one past its 30 days refuses the whole request.
 */
export async function restoreSessions(ctx: DataContext, ids: readonly string[]): Promise<Result<number, RestoreSessionError>> {
  const puts: Put[] = [];
  const removes: RecordKey[] = [];
  for (const id of ids) {
    const [held, current] = await Promise.all([ctx.store.get(removed(id)), ctx.store.get(live(id))]);
    if (held === undefined || held.deleted || (current !== undefined && !current.deleted)) continue;
    const made = removedSessionFromData(held.data);
    if (!made.ok) return { ok: false, error: { code: "invalid-record", reason: made.error } };
    if (!canRestore(made.value.removedAt, ctx.now())) return { ok: false, error: { code: "expired" } };
    puts.push({ key: live(id), data: sessionToData(keepAsOwn(made.value.session)) });
    removes.push(removed(id));
  }
  if (puts.length === 0) return { ok: false, error: { code: "not-found" } };
  const written = await commitRecords(ctx, { puts, removes });
  return written.ok ? { ok: true, value: puts.length } : written;
}
