import { z } from "zod";
import { checkRecord, seedClock, type DataContext } from "./context";
import { compareHlc } from "./hlc";
import { quarantineEntry } from "./ingest";
import { canonicalJson, type Json } from "./json";
import { compareKeys, describeIssues, type StoredRecord } from "./record";
import { err, ok, type Result } from "@sinew/domain";
import type { QuarantineCode, QuarantineEntry, RestorePointSummary } from "./store";

export const BACKUP_FORMAT = "sinew-backup";
export const BACKUP_VERSION = 1;

/**
 * Backup file, version 1. It holds the archive (every synced collection, tombstones
 * included, in key order) and nothing else: no outbox, cursor, quarantine,
 * restore points, and never the device secrets (see `secrets.ts`).
 *
 * Local-only collections (caches, UI state) are NOT in a backup by default: they are rebuildable and a cache
 * restored from an old file is worse than an empty one. A caller that wants some of them says so with
 * `BackupOptions.includeLocal`, on export and on import/restore alike; without it the rows of local collections
 * found in a file are skipped and counted (`skippedLocal`).
 * `checksum` is the SHA-256 of the canonical text of `records`.
 */
interface BackupFile {
  readonly format: typeof BACKUP_FORMAT;
  readonly version: typeof BACKUP_VERSION;
  readonly exportedAt: number;
  readonly checksum: string;
  readonly records: readonly StoredRecord[];
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

const checksumOf = async (records: readonly Json[]): Promise<string> => `sha256:${await sha256Hex(canonicalJson(records))}`;

export interface BackupOptions {
  /**
   * Local-only collections to carry in the file (and to take back from it). A name that is not a local-only
   * collection of the store is ignored: synced collections are always included.
   */
  readonly includeLocal?: readonly string[];
}

const wantedLocal = (ctx: DataContext, options: BackupOptions | undefined): readonly string[] => (options?.includeLocal ?? []).filter((name) => ctx.store.localOnly.has(name));

/** The whole archive as backup text, ready to be saved to a file. */
export async function exportBackup(ctx: DataContext, options?: BackupOptions): Promise<string> {
  const local = await Promise.all(wantedLocal(ctx, options).map((name) => ctx.store.list(name)));
  const records = [...(await ctx.store.allRecords()), ...local.flat()].sort(compareKeys);
  const file: BackupFile = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: ctx.now(),
    checksum: await checksumOf(records),
    records,
  };
  return JSON.stringify(file);
}

const BackupEnvelope = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.number().int(),
  exportedAt: z.number().int().nonnegative(),
  checksum: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  records: z.array(z.unknown()),
});

interface FileFailure {
  readonly code: Exclude<QuarantineCode, "invalid-record" | "import-conflict">;
  readonly reason: string;
}

/** File-level checks, in order: JSON, version, structure, checksum. The rows are not looked at yet. */
async function parseBackup(text: string): Promise<Result<readonly unknown[], FileFailure>> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    return err({ code: "malformed-json", reason: cause instanceof Error ? cause.message : "not valid JSON" });
  }
  if (typeof parsed !== "object" || parsed === null || (parsed as { format?: unknown }).format !== BACKUP_FORMAT) {
    return err({ code: "invalid-structure", reason: `not a ${BACKUP_FORMAT} file` });
  }
  // The version is read before the rest of the shape: a future version may change the shape.
  const version = (parsed as { version?: unknown }).version;
  if (version !== BACKUP_VERSION) return err({ code: "unsupported-version", reason: `version ${String(version)}, this app reads ${BACKUP_VERSION}` });
  const envelope = BackupEnvelope.safeParse(parsed);
  if (!envelope.success) return err({ code: "invalid-structure", reason: describeIssues(envelope.error) });
  if ((await checksumOf(envelope.data.records as readonly Json[])) !== envelope.data.checksum) {
    return err({ code: "checksum-mismatch", reason: "the file was altered or damaged after it was written" });
  }
  return ok(envelope.data.records);
}

export type BackupError = FileFailure & { readonly quarantineId: string };

export interface ReadBackup {
  /** Synced rows: they replace or merge into the archive and reach the outbox. */
  readonly records: readonly StoredRecord[];
  /** Rows of the local-only collections asked for with `includeLocal`: stored on this device, never sent. */
  readonly local: readonly StoredRecord[];
  readonly quarantined: number;
  /** Rows of local-only collections left out because the caller did not ask for them. */
  readonly skippedLocal: number;
}

/**
 * Validate a backup and keep what is valid. A broken file is quarantined whole
 * (its raw text is kept); in a sound file each invalid row is quarantined on
 * its own and never blocks the valid ones. Repeated keys resolve by stamp.
 */
async function readBackup(ctx: DataContext, text: string, options?: BackupOptions): Promise<Result<ReadBackup, BackupError>> {
  const rows = await parseBackup(text);
  if (!rows.ok) {
    const entry = quarantineEntry(ctx, "backup", rows.error.code, rows.error.reason, text);
    await ctx.store.quarantine([entry]);
    return err({ ...rows.error, quarantineId: entry.id });
  }
  const winners = new Map<string, StoredRecord>();
  const refused: QuarantineEntry[] = [];
  rows.value.forEach((row, index) => {
    const checked = checkRecord(ctx, row);
    if (!checked.ok) {
      refused.push(quarantineEntry(ctx, "backup", "invalid-record", `records[${index}]: ${checked.error}`, row));
      return;
    }
    const key = `${checked.value.collection}\u0000${checked.value.id}`;
    const current = winners.get(key);
    if (current === undefined || compareHlc(checked.value.hlc, current.hlc) > 0) winners.set(key, checked.value);
  });
  if (refused.length > 0) await ctx.store.quarantine(refused);
  const wanted = new Set(wantedLocal(ctx, options));
  const all = [...winners.values()].sort(compareKeys);
  const isLocal = (r: StoredRecord): boolean => ctx.store.localOnly.has(r.collection);
  const local = all.filter((r) => isLocal(r) && wanted.has(r.collection));
  const skippedLocal = all.filter((r) => isLocal(r) && !wanted.has(r.collection)).length;
  return ok({ records: all.filter((r) => !isLocal(r)), local, quarantined: refused.length, skippedLocal });
}

export interface ImportSummary {
  readonly written: number;
  readonly stale: number;
  readonly quarantined: number;
  readonly skippedLocal: number;
}

/**
 * Merge a backup into the current data. Each row becomes a local write only if
 * it is newer than what is stored (last-writer-wins), so nothing newer is ever
 * overwritten and no restore point is needed; written rows reach the outbox.
 */
export async function importBackup(ctx: DataContext, text: string, options?: BackupOptions): Promise<Result<ImportSummary, BackupError>> {
  const read = await readBackup(ctx, text, options);
  if (!read.ok) return read;
  // Synced and local rows are separate writes: the store keeps local rows out of the outbox by itself.
  const outcomes = await ctx.store.write([...read.value.records, ...read.value.local]);
  await seedClock(ctx);
  const written = outcomes.filter((o) => o === "written").length;
  return ok({ written, stale: outcomes.length - written, quarantined: read.value.quarantined, skippedLocal: read.value.skippedLocal });
}

export interface RestoreSummary {
  readonly restorePoint: RestorePointSummary;
  readonly restored: number;
  readonly quarantined: number;
  readonly skippedLocal: number;
}

/**
 * Replace the local data with the backup. The previous state is stored as a
 * restore point in the same transaction, before anything is overwritten, so
 * the restore can always be undone. Restored rows keep their stamps and all
 * enter the outbox (pushing what the server already has is idempotent); the
 * cursor restarts from 0, so a full pull re-resolves them against the cloud
 * by last-writer-wins. Local-only collections are not part of the replaced state (the store keeps them as they
 * are, and the restore point does not hold them); those asked for with `includeLocal` are written afterwards,
 * outside the restore point and never into the outbox.
 */
export async function restoreBackup(ctx: DataContext, text: string, options?: BackupOptions): Promise<Result<RestoreSummary, BackupError>> {
  const read = await readBackup(ctx, text, options);
  if (!read.ok) return read;
  const { records, local } = read.value;
  const restorePoint = await ctx.store.replaceAll({ records, outbox: records, cursor: 0 }, { id: ctx.newId(), createdAt: ctx.now(), reason: "restore" });
  if (local.length > 0) await ctx.store.write(local);
  await seedClock(ctx);
  return ok({ restorePoint, restored: records.length + local.length, quarantined: read.value.quarantined, skippedLocal: read.value.skippedLocal });
}

export type UndoError = { readonly code: "not-found" };

/**
 * Go back to a restore point. This overwrites too, so it stores a restore
 * point of its own first: an undo can be undone.
 */
export async function undoRestore(ctx: DataContext, pointId: string): Promise<Result<RestorePointSummary, UndoError>> {
  const point = await ctx.store.getRestorePoint(pointId);
  if (point === undefined) return err({ code: "not-found" });
  const redo = await ctx.store.replaceAll(point.snapshot, { id: ctx.newId(), createdAt: ctx.now(), reason: "undo" });
  await seedClock(ctx);
  return ok(redo);
}
