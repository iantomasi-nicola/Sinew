import { z } from "zod";
import { err, ok, type Result } from "@sinew/domain";
import { putRecord, type DataContext } from "./context";
import { canonicalJson, toJson, type Json } from "./json";
import { fingerprintOf, LEGACY_MARKS_COLLECTION, markId, QUARANTINE_MARK_COLLECTION, type LegacyConflict } from "./legacy-apply";
import { LEGACY_NAMESPACE, uuidV5 } from "./legacy-ids";
import { isSecretName } from "./secret-names";
import type { QuarantineEntry } from "./store";

/**
 * After the import: reading what waits in the quarantine, and deciding it (SNW-925).
 *
 *  - A QUARANTINE ROW (`old Engine <path>: <reason>`): can be ignored (it leaves the list and stays ignored while the old row is
 *    as it was: a mark in the synced `legacy_imports`) or downloaded as JSON without anything sensitive.
 *  - A CONFLICT (`import-conflict`): a record changed in Sinew while the old row changed too. Sinew's record was left alone; the
 *    old row's version waits in the entry. The person keeps theirs, takes Engine's, or (foods and recipes only) keeps both.
 *    Whatever they choose, the mark of the record takes Engine's version as «seen», so the next import is not a conflict again.
 */

const ROW_PREFIX = "old Engine ";

export interface LegacyQuarantineRow {
  readonly kind: "row";
  readonly entry: QuarantineEntry;
  readonly path: string;
  readonly reason: string;
}
export interface LegacyQuarantineConflict {
  readonly kind: "conflict";
  readonly entry: QuarantineEntry;
  readonly conflict: LegacyConflict;
}
export type LegacyQuarantineItem = LegacyQuarantineRow | LegacyQuarantineConflict;

const ConflictPayload = z.object({
  collection: z.string().min(1).max(64),
  id: z.string().min(1).max(100),
  legacyPath: z.string().max(400),
  reason: z.enum(["edited-in-sinew", "deleted-in-sinew"]),
  incoming: z.custom<Json>((v) => v !== undefined),
});

/** What an entry of the quarantine is: a row or a conflict of the old-Engine import, or `null` for anything else (a backup file, the cloud). */
export function classifyQuarantine(entry: QuarantineEntry): LegacyQuarantineItem | null {
  if (entry.source !== "backup") return null;
  if (entry.code === "import-conflict") {
    const parsed = ConflictPayload.safeParse(entry.payload);
    return parsed.success ? { kind: "conflict", entry, conflict: parsed.data } : null;
  }
  if (entry.code !== "invalid-record" || !entry.reason.startsWith(ROW_PREFIX)) return null;
  const rest = entry.reason.slice(ROW_PREFIX.length);
  const cut = rest.indexOf(": ");
  return cut < 0 ? { kind: "row", entry, path: rest, reason: "" } : { kind: "row", entry, path: rest.slice(0, cut), reason: rest.slice(cut + 2) };
}

// ---------------------------------------------------------------- the download of one piece

const MAX_DEPTH = 40;

/**
 * The payload of a quarantined piece for a file the person keeps or sends: values of properties that look like keys or tokens
 * are replaced, and an embedded image (`data:` URL) or a very long text is left out. The importer never lets keys or images into
 * a payload; this is the second lock, so the file is safe even for an entry written by another version.
 */
export function redactForDownload(value: unknown, depth = 0): Json {
  if (depth > MAX_DEPTH) return "[too deep]";
  if (typeof value === "string") return value.startsWith("data:") ? "[image removed]" : value.length > 2000 ? "[long text removed]" : value;
  if (Array.isArray(value)) return value.map((x) => redactForDownload(x, depth + 1));
  if (typeof value === "object" && value !== null) {
    const out: Record<string, Json> = {};
    for (const [k, v] of Object.entries(value)) Object.defineProperty(out, k, { value: isSecretName(k) ? "[removed]" : redactForDownload(v, depth + 1), enumerable: true, writable: true, configurable: true });
    return out;
  }
  return toJson(value);
}

/** The text of the file for one piece: what it is, why it waits, and the (redacted) original. */
export function downloadTextOf(item: LegacyQuarantineItem): string {
  const body =
    item.kind === "row"
      ? { kind: "sinew-legacy-quarantine-row", path: item.path, reason: item.reason, payload: redactForDownload(item.entry.payload) }
      : { kind: "sinew-legacy-conflict", collection: item.conflict.collection, legacyPath: item.conflict.legacyPath, reason: item.conflict.reason, engine: redactForDownload(item.conflict.incoming) };
  return `${JSON.stringify(body, null, 2)}\n`;
}

// ---------------------------------------------------------------- ignore

/** Ignores a row: it leaves the quarantine and does not come back with the next import of the same file. */
export async function ignoreQuarantineRow(ctx: DataContext, row: LegacyQuarantineRow): Promise<Result<void, string>> {
  const mark: Json = { collection: QUARANTINE_MARK_COLLECTION, id: row.entry.id, legacyPath: row.path, fingerprint: fingerprintOf(row.entry.payload) };
  const written = await putRecord(ctx, { collection: LEGACY_MARKS_COLLECTION, id: markId(QUARANTINE_MARK_COLLECTION, row.entry.id) }, mark);
  if (!written.ok) return err(written.error.code === "invalid-record" ? written.error.reason : written.error.code);
  await ctx.store.removeQuarantine(row.entry.id);
  return ok(undefined);
}

// ---------------------------------------------------------------- conflicts

export type ConflictChoice = "mine" | "engine" | "both" | "fill";

/** Collections where keeping both means two real things (two foods, two recipes). A day-keyed record cannot be doubled. */
export const BOTH_COLLECTIONS: readonly string[] = ["foods", "recipes"];

export interface FieldDifference {
  readonly field: string;
  /** Short text of the value in Sinew (`null` when the field is absent or the record was deleted). */
  readonly mine: string | null;
  readonly engine: string | null;
}

const short = (v: Json | undefined): string | null => {
  if (v === undefined) return null;
  const text = typeof v === "string" ? v : JSON.stringify(v);
  return text.length > 80 ? `${text.slice(0, 77)}...` : text;
};

/** The top-level fields that differ between Sinew's record and the version of the old row, sorted by name. */
export function differences(mine: Json | null, engine: Json): readonly FieldDifference[] {
  const a = typeof mine === "object" && mine !== null && !Array.isArray(mine) ? (mine as Record<string, Json>) : {};
  const b = typeof engine === "object" && engine !== null && !Array.isArray(engine) ? (engine as Record<string, Json>) : {};
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  return names.filter((n) => canonicalJson(a[n] ?? null) !== canonicalJson(b[n] ?? null) || (a[n] === undefined) !== (b[n] === undefined)).map((field) => ({ field, mine: mine === null ? null : short(a[field]), engine: short(b[field]) }));
}

const isRecordData = (v: Json | undefined): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * «Fill the gaps»: Sinew's record stays as it is and takes from the old row only the fields it does not have (the body fat Engine
 * knew for a day that Sinew weighed by hand, the note of a planned item). A field both have is never changed, so nothing the person
 * wrote is overwritten. `null` when the old row has nothing to add (the choice would change nothing) or either side is not a plain record.
 */
export function fillGaps(mine: Json | null, incoming: Json): Json | null {
  if (!isRecordData(mine) || !isRecordData(incoming)) return null;
  const extra = Object.keys(incoming).filter((k) => mine[k] === undefined);
  if (extra.length === 0) return null;
  return { ...mine, ...Object.fromEntries(extra.map((k) => [k, incoming[k] as Json])) };
}

export type ResolveError = { readonly code: "not-a-conflict" } | { readonly code: "both-not-allowed"; readonly collection: string } | { readonly code: "nothing-to-fill" } | { readonly code: "write-failed"; readonly reason: string };

const copyId = (collection: string, id: string, incoming: Json): string => uuidV5(LEGACY_NAMESPACE, `both\u0000${collection}\u0000${id}\u0000${fingerprintOf(incoming)}`);

/**
 * Decides a conflict. Every step is idempotent, so a crash in the middle is repaired by choosing again:
 *  - mine: Sinew's record stays; - engine: the old row's version replaces it (a deleted record comes back);
 *  - both: Sinew's record stays and the old row's version is added as a second record named «… (Engine)» (id derived, never twice).
 * Last the mark takes the old row's version as seen and the entry leaves the quarantine.
 */
export async function resolveConflict(ctx: DataContext, item: LegacyQuarantineConflict, choice: ConflictChoice): Promise<Result<void, ResolveError>> {
  const { collection, id, legacyPath, incoming } = item.conflict;
  const key = { collection, id };
  if (choice === "both" && !BOTH_COLLECTIONS.includes(collection)) return err({ code: "both-not-allowed", collection });
  if (choice === "fill") {
    const current = await ctx.store.get(key);
    const filled = current === undefined || current.deleted ? null : fillGaps(current.data as Json, incoming);
    if (filled === null) return err({ code: "nothing-to-fill" });
    const written = await putRecord(ctx, key, filled);
    if (!written.ok) return err({ code: "write-failed", reason: written.error.code === "invalid-record" ? written.error.reason : written.error.code });
  } else if (choice === "engine") {
    const written = await putRecord(ctx, key, incoming);
    if (!written.ok) return err({ code: "write-failed", reason: written.error.code === "invalid-record" ? written.error.reason : written.error.code });
  } else if (choice === "both") {
    const newId = copyId(collection, id, incoming);
    const base = typeof incoming === "object" && incoming !== null && !Array.isArray(incoming) ? (incoming as Record<string, Json>) : {};
    // The data carries its own id: it must be the copy's, not the original's.
    const named: Json = { ...base, ...("id" in base ? { id: newId } : {}), ...(typeof base["name"] === "string" ? { name: `${base["name"]} (Engine)`.slice(0, 120) } : {}) };
    const copy = await putRecord(ctx, { collection, id: newId }, named);
    if (!copy.ok) return err({ code: "write-failed", reason: copy.error.code === "invalid-record" ? copy.error.reason : copy.error.code });
  }
  const mark: Json = { collection, id, legacyPath, fingerprint: fingerprintOf(incoming) };
  const marked = await putRecord(ctx, { collection: LEGACY_MARKS_COLLECTION, id: markId(collection, id) }, mark);
  if (!marked.ok) return err({ code: "write-failed", reason: marked.error.code === "invalid-record" ? marked.error.reason : marked.error.code });
  await ctx.store.removeQuarantine(item.entry.id);
  return ok(undefined);
}
