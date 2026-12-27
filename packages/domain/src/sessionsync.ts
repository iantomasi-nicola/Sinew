import { createActivity, type Activity, type ActivityError, type ActivityInput } from "./activities";
import type { IsoDate } from "./calendar";
import { err, ok, type Result } from "./result";

/**
 * A session that lives both here and on intervals.icu: what happens when the two differ, and when it is no longer there.
 * Pure rules, no clock, no network, no storage. The person's decisions of 26/12/2026 (docs/PRODUCT_SPEC.md, «intervals.icu»):
 *  - Q2: field by field, what the person changed here stays and everything else follows intervals.icu; only a field changed on
 *    BOTH sides since the last import is a conflict, and the person chooses.
 *  - Q3: a session deleted there is taken away here too (recoverable for 30 days), but only behind the guards of `planRemovals`.
 *
 * The «last imported value» is remembered only for the fields the person changed (`edits`): a field without an entry IS the last
 * imported value, so a session nobody touched carries nothing extra.
 */
export const SESSION_FIELDS = ["name", "sport", "day", "startMinute", "durationSeconds", "distanceMeters", "elevationGainMeters", "avgHeartRate", "energyKcal"] as const;
export type SessionField = (typeof SESSION_FIELDS)[number];

/** `null` means «no value there»: it is never written as 0. */
export type FieldValue = string | number | null;

export type FieldEdit = Readonly<{
  /** The value intervals.icu had when the person changed it (or when they last chose between the two). */
  imported: FieldValue;
  /** Present only while the field is in conflict: the value intervals.icu has now, different from `imported` and from the person's. */
  incoming?: FieldValue;
}>;
export type SessionEdits = Readonly<{ [F in SessionField]?: FieldEdit }>;

export type SyncedSession = Readonly<{
  activity: Activity;
  name?: string;
  edits: SessionEdits;
  /** No longer on intervals.icu, and kept here as the person's own. */
  gone?: true;
}>;

export type SessionInput = Readonly<{ activity: ActivityInput; name?: string | undefined; edits?: SessionEdits | undefined; gone?: boolean | undefined }>;

export type SyncedSessionError = ActivityError | "invalid-name" | "invalid-edit";

/** Longest name kept, as in the read from intervals.icu. */
const MAX_NAME = 2000;

export function fieldValue(session: SyncedSession, field: SessionField): FieldValue {
  return (field === "name" ? session.name : session.activity[field]) ?? null;
}

function without<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  const copy: Partial<T> = { ...value };
  delete copy[key];
  return copy as Omit<T, K>;
}

/** The session with one field replaced; the activity factory is the only judge of the new value. */
function withField(session: SyncedSession, field: SessionField, value: FieldValue): Result<SyncedSession, SyncedSessionError> {
  if (field === "name") {
    if (value !== null && (typeof value !== "string" || value.trim() === "" || value.length > MAX_NAME)) return err("invalid-name");
    return ok(value === null ? without(session, "name") : { ...session, name: value });
  }
  const rest = without(session.activity, field);
  const made = createActivity((value === null ? rest : { ...rest, [field]: value }) as ActivityInput);
  return made.ok ? ok({ ...session, activity: made.value }) : made;
}

function freeze(session: SyncedSession): SyncedSession {
  return Object.freeze({ ...session, edits: Object.freeze({ ...session.edits }) });
}

export function createSyncedSession(input: SessionInput): Result<SyncedSession, SyncedSessionError> {
  const made = createActivity(input.activity);
  if (!made.ok) return made;
  const bare: SyncedSession = { activity: made.value, edits: {} };
  const named = input.name === undefined ? ok(bare) : withField(bare, "name", input.name);
  if (!named.ok) return named;
  const edits: { [F in SessionField]?: FieldEdit } = {};
  for (const field of SESSION_FIELDS) {
    const edit = input.edits?.[field];
    if (edit === undefined) continue;
    // Both remembered values must be ones the session could hold: choosing «intervals.icu» later cannot then fail.
    if (!withField(named.value, field, edit.imported).ok) return err("invalid-edit");
    if (edit.incoming !== undefined && !withField(named.value, field, edit.incoming).ok) return err("invalid-edit");
    edits[field] = Object.freeze({ imported: edit.imported, ...(edit.incoming === undefined ? {} : { incoming: edit.incoming }) });
  }
  return ok(freeze({ ...named.value, edits, ...(input.gone === true ? { gone: true as const } : {}) }));
}

export const isEdited = (session: SyncedSession): boolean => SESSION_FIELDS.some((f) => session.edits[f] !== undefined);

/** The fields the person must choose for, in the order they are shown. */
export const conflictFields = (session: SyncedSession): readonly SessionField[] => SESSION_FIELDS.filter((f) => session.edits[f]?.incoming !== undefined);

/**
 * One import. Without a stored session the remote one is taken whole. Otherwise, field by field:
 *  - not changed here: the remote value;
 *  - changed here, and the remote is still what it was: the person's value;
 *  - changed here, and the remote now says the same: agreed, nothing left to remember;
 *  - changed here, and the remote says something else again: the person's value stays and the field is in conflict.
 * Merging the same read again changes nothing, and a conflict closes by itself if intervals.icu goes back.
 */
export function mergeSession(stored: SyncedSession | null, remote: Readonly<{ activity: Activity; name?: string }>): Result<SyncedSession, SyncedSessionError> {
  const fresh = createSyncedSession(remote);
  if (!fresh.ok || stored === null) return fresh;
  let merged = fresh.value;
  const edits: { [F in SessionField]?: FieldEdit } = {};
  for (const field of SESSION_FIELDS) {
    const edit = stored.edits[field];
    if (edit === undefined) continue;
    const mine = fieldValue(stored, field);
    const theirs = fieldValue(fresh.value, field);
    if (mine === theirs) continue;
    const kept = withField(merged, field, mine);
    if (!kept.ok) return kept;
    merged = kept.value;
    edits[field] = theirs === edit.imported ? { imported: edit.imported } : { imported: edit.imported, incoming: theirs };
  }
  return ok(freeze({ ...merged, edits }));
}

/**
 * The person changes some fields. Going back to what intervals.icu has forgets the change. A field that was in conflict and is typed
 * again is decided: the person's new value is newer than both.
 */
export function editSession(session: SyncedSession, values: Readonly<{ [F in SessionField]?: FieldValue }>): Result<SyncedSession, SyncedSessionError> {
  let next = session;
  const edits: { [F in SessionField]?: FieldEdit } = { ...session.edits };
  for (const field of SESSION_FIELDS) {
    const value = values[field];
    const before = fieldValue(session, field);
    if (value === undefined || value === before) continue;
    const changed = withField(next, field, value);
    if (!changed.ok) return changed;
    next = changed.value;
    const edit = session.edits[field];
    const there = edit === undefined ? before : edit.incoming === undefined ? edit.imported : edit.incoming;
    if (value === there) delete edits[field];
    else edits[field] = { imported: there };
  }
  return ok(freeze({ ...next, edits }));
}

export type ConflictChoice = "mine" | "theirs";

/** Closes the conflicts that have a choice; a field without one stays open. */
export function resolveConflicts(session: SyncedSession, choices: Readonly<{ [F in SessionField]?: ConflictChoice }>): Result<SyncedSession, SyncedSessionError> {
  let next = session;
  const edits: { [F in SessionField]?: FieldEdit } = { ...session.edits };
  for (const field of conflictFields(session)) {
    const choice = choices[field];
    const incoming = session.edits[field]?.incoming;
    if (choice === undefined || incoming === undefined) continue;
    if (choice === "mine") {
      edits[field] = { imported: incoming };
      continue;
    }
    const taken = withField(next, field, incoming);
    if (!taken.ok) return taken;
    next = taken.value;
    delete edits[field];
  }
  return ok(freeze({ ...next, edits }));
}

/** The session stays here as the person's own: it is not on intervals.icu any more. If it comes back there, `mergeSession` joins them again. */
export function keepAsOwn(session: SyncedSession): SyncedSession {
  return freeze({ ...session, activity: Object.freeze({ ...session.activity, source: "manual" as const }), gone: true });
}

// ---------------------------------------------------------------------------------------------- deleted on intervals.icu

/** More than this many sessions, or more than this percentage of the ones in the window, never disappear without asking. */
export const MAX_SILENT_REMOVALS = 10;
export const MAX_SILENT_REMOVAL_PERCENT = 20;
/** How long a removed session can be brought back. */
export const RESTORE_DAYS = 30;

export type RemovalInput = Readonly<{
  sessions: readonly SyncedSession[];
  /** Ids of sessions something of the person points at (gear, effort, a personal record). */
  linkedIds: ReadonlySet<string>;
  /** Every id the answer contained, whether or not Sinew could convert it: what is there is not missing. */
  remoteIds: ReadonlySet<string>;
  /** The days that were asked for. */
  window: Readonly<{ from: IsoDate; to: IsoDate }>;
  /** False when any part of the answer was refused: then nobody can say that something is missing. */
  complete: boolean;
}>;

export type RemovalPlan =
  /** Nothing is missing. */
  | Readonly<{ kind: "none" }>
  /** The answer cannot be trusted to be whole, or is empty while there are sessions here: nothing changes. */
  | Readonly<{ kind: "incomplete" | "empty-answer" }>
  /** `remove` go (recoverable), `keep` become the person's own. With `confirm` nothing happens until the person says so. */
  | Readonly<{ kind: "apply" | "confirm"; remove: readonly SyncedSession[]; keep: readonly SyncedSession[] }>;

/** The day intervals.icu knows, even when the person moved the session here. */
function dayThere(session: SyncedSession): string {
  const edit = session.edits.day;
  return edit === undefined ? session.activity.day : String(edit.imported);
}

/** Which sessions intervals.icu no longer has, and what may be done about it. In doubt, nothing. */
export function planRemovals(input: RemovalInput): RemovalPlan {
  // Without its intervals.icu id a session cannot be looked for, so it can never be called missing.
  const inWindow = input.sessions.filter((s) => {
    const day = dayThere(s);
    return s.activity.source === "intervals" && s.activity.externalId !== undefined && day >= input.window.from && day <= input.window.to;
  });
  const missing = inWindow.filter((s) => !input.remoteIds.has(s.activity.externalId ?? ""));
  if (missing.length === 0) return { kind: "none" };
  if (!input.complete) return { kind: "incomplete" };
  if (input.remoteIds.size === 0) return { kind: "empty-answer" };
  const isMine = (s: SyncedSession): boolean => isEdited(s) || input.linkedIds.has(s.activity.id);
  // Every missing session counts for the limit, the protected ones too: what is measured is how strange the answer looks.
  const strange = missing.length > MAX_SILENT_REMOVALS || missing.length * 100 > inWindow.length * MAX_SILENT_REMOVAL_PERCENT;
  return Object.freeze({ kind: strange ? "confirm" : "apply", remove: missing.filter((s) => !isMine(s)), keep: missing.filter(isMine) });
}

/** Whether a session removed at `removedAt` can still be brought back at `now` (epoch milliseconds). */
export const canRestore = (removedAt: number, now: number): boolean => now - removedAt <= RESTORE_DAYS * 86_400_000;
