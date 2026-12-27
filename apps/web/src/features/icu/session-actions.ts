import { commitRecords, putRecord, removalChange, sessionFromData, sessionToData, type DataContext, type Json, type LocalStore } from "@sinew/data";
import { editSession, err, isEdited, ok, resolveConflicts, type ConflictChoice, type FieldValue, type Result, type SessionField, type SyncedSession, type SyncedSessionError } from "@sinew/domain";
import { ACTIVITIES } from "./collections";
import { NO_REMOVALS, setRemovals } from "./removals";

/*
  Everything the person can do to a session shared with intervals.icu. Each write starts from the record as it is NOW, so a refresh that
  ran while the screen was open is not undone, and each one answers with the way back.
*/

export type SessionWrite = Result<{ readonly undo: () => Promise<boolean> }, string>;

async function change(ctx: DataContext, id: string, next: (session: SyncedSession) => Result<SyncedSession, SyncedSessionError>): Promise<SessionWrite> {
  const key = { collection: ACTIVITIES, id };
  const stored = await ctx.store.get(key);
  if (stored === undefined || stored.deleted) return err("not-found");
  const session = sessionFromData(stored.data);
  if (!session.ok) return session;
  const changed = next(session.value);
  if (!changed.ok) return changed;
  const written = await putRecord(ctx, key, sessionToData(changed.value));
  if (!written.ok) return err(written.error.code);
  const before: Json = stored.data;
  return ok({ undo: async () => (await putRecord(ctx, key, before)).ok });
}

/** The person corrects a session: only the fields given, and only the ones that really differ, become theirs. */
export const saveSession = (ctx: DataContext, id: string, values: Readonly<{ [F in SessionField]?: FieldValue }>): Promise<SessionWrite> => change(ctx, id, (s) => editSession(s, values));

export const chooseVersion = (ctx: DataContext, id: string, choices: Readonly<{ [F in SessionField]?: ConflictChoice }>): Promise<SessionWrite> => change(ctx, id, (s) => resolveConflicts(s, choices));

/** The sessions something of the person points at: gear, how hard it was, a personal record. */
export async function linkedSessions(store: LocalStore): Promise<ReadonlySet<string>> {
  const [uses, efforts, records] = await Promise.all([store.list("gear_uses"), store.list("session_efforts"), store.list("personal_records")]);
  const pointed = [...uses, ...records].map((r) => (r.data as { readonly activityId?: unknown } | null)?.activityId);
  return new Set([...efforts.map((r) => r.id), ...pointed.filter((id): id is string => typeof id === "string")]);
}

/** The answer to «too many at once». `remove` still spares what is the person's (changed or linked since); `keep` makes them all theirs. */
export async function confirmRemovals(ctx: DataContext, ids: readonly string[], answer: "remove" | "keep"): Promise<Result<{ readonly removed: readonly string[] }, string>> {
  const linked = await linkedSessions(ctx.store);
  const remove: SyncedSession[] = [];
  const keep: SyncedSession[] = [];
  for (const id of ids) {
    const stored = await ctx.store.get({ collection: ACTIVITIES, id });
    const session = stored === undefined || stored.deleted ? null : sessionFromData(stored.data);
    if (session === null || !session.ok || session.value.activity.source !== "intervals") continue;
    if (answer === "remove" && !isEdited(session.value) && !linked.has(id)) remove.push(session.value);
    else keep.push(session.value);
  }
  const written = await commitRecords(ctx, removalChange({ remove, keep }, ctx.now()));
  if (!written.ok) return err(written.error.code);
  setRemovals(NO_REMOVALS);
  return ok({ removed: remove.map((s) => s.activity.id) });
}
