import { err, ok, type Result } from "@sinew/domain";
import { z } from "zod";
import { putRecord, removeRecord, type DataContext } from "./context";
import { HLC_PATTERN } from "./hlc";
import { canonicalJson, type Json } from "./json";
import { LEGACY_UNDO_COLLECTION } from "./local-names";
import { nameUuid } from "./name-uuid";
import type { CollectionSchemas } from "./record";
import { LEGACY_MARKS_COLLECTION, markId } from "./legacy-apply";
import type { LegacyImportPlan } from "./legacy-import";
import type { QuarantineEntry } from "./store";

/**
 * Undoing an import. Before writing, `captureLegacyPreImage` keeps what the device held for every record the plan would
 * touch (and its ownership mark) and the whole quarantine. `undoLegacyImport` puts exactly that back: a record that did
 * not exist is deleted (a tombstone, so the other devices learn of it), a record that changed gets its old data back, a
 * deleted one is deleted again, and the quarantine returns to its entries. Records the plan never named (what the person
 * added since) are not touched. It goes through the ordinary writes, so it syncs like any edit; running it twice is harmless.
 * The pre-image is plain data (it can be kept for the session or in a file), and it never holds anything the store did not.
 */

export interface LegacyPreImageRecord {
  readonly collection: string;
  readonly id: string;
  /** What the store held: `null` when there was no row at all. */
  readonly before: { readonly data: Json; readonly deleted: boolean } | null;
  /**
   * The stamp the import left on the record (set by `sealLegacyPreImage` once the import has written). An undo then leaves
   * alone a record whose stamp is different: it was edited, or came from another device, after the import, and the old
   * version must never win over newer data.
   */
  readonly after?: string;
}

export interface LegacyPreImage {
  readonly records: readonly LegacyPreImageRecord[];
  readonly quarantine: readonly QuarantineEntry[];
}

export interface LegacyUndoSummary {
  /** Records that the import created (or revived) and are now deleted again (the ownership marks are bookkeeping and not counted). */
  readonly removed: number;
  /** Records that the import changed and now have their previous data back. */
  readonly restored: number;
  /** Quarantine entries that the import added and are now gone, and entries it released that are back. */
  readonly quarantineRemoved: number;
  readonly quarantineRestored: number;
  /** Records left as they are because they changed after the import (newer data is never overwritten by an undo). */
  readonly keptEdited: number;
}

export type LegacyUndoError = { readonly code: "write-failed"; readonly collection: string; readonly id: string; readonly reason: string };

export async function captureLegacyPreImage(ctx: DataContext, plan: LegacyImportPlan): Promise<LegacyPreImage> {
  const keys = plan.records.flatMap((r) => [
    { collection: r.collection, id: r.id },
    { collection: LEGACY_MARKS_COLLECTION, id: markId(r.collection, r.id) },
  ]);
  const records: LegacyPreImageRecord[] = [];
  for (const key of keys) {
    const stored = await ctx.store.get(key);
    records.push({ ...key, before: stored === undefined ? null : { data: stored.data as Json, deleted: stored.deleted } });
  }
  return { records, quarantine: await ctx.store.listQuarantine() };
}

/** Records, for each record of the pre-image, the stamp the import left on it: call it when the import has written. */
export async function sealLegacyPreImage(ctx: DataContext, pre: LegacyPreImage): Promise<LegacyPreImage> {
  const records: LegacyPreImageRecord[] = [];
  for (const r of pre.records) {
    const stored = await ctx.store.get({ collection: r.collection, id: r.id });
    records.push(stored === undefined ? r : { ...r, after: stored.hlc });
  }
  return { ...pre, records };
}

export async function undoLegacyImport(ctx: DataContext, pre: LegacyPreImage): Promise<Result<LegacyUndoSummary, LegacyUndoError>> {
  let removed = 0;
  let restored = 0;
  let keptEdited = 0;
  for (const r of pre.records) {
    const key = { collection: r.collection, id: r.id };
    const current = await ctx.store.get(key);
    if (r.after !== undefined && current !== undefined && current.hlc !== r.after) {
      if (r.collection !== LEGACY_MARKS_COLLECTION) keptEdited += 1;
      continue;
    }
    const alive = current !== undefined && !current.deleted;
    if (r.before === null || r.before.deleted) {
      if (!alive) continue;
      const gone = await removeRecord(ctx, key);
      if (!gone.ok) return err({ code: "write-failed", ...key, reason: gone.error.code });
      if (r.collection !== LEGACY_MARKS_COLLECTION) removed += 1;
      continue;
    }
    if (alive && canonicalJson(current.data) === canonicalJson(r.before.data)) continue;
    const back = await putRecord(ctx, key, r.before.data);
    if (!back.ok) return err({ code: "write-failed", ...key, reason: back.error.code === "invalid-record" ? back.error.reason : back.error.code });
    if (r.collection !== LEGACY_MARKS_COLLECTION) restored += 1;
  }

  const before = new Map(pre.quarantine.map((q) => [q.id, q]));
  const now = await ctx.store.listQuarantine();
  let quarantineRemoved = 0;
  for (const q of now) {
    if (before.has(q.id)) continue;
    await ctx.store.removeQuarantine(q.id);
    quarantineRemoved += 1;
  }
  const present = new Set(now.map((q) => q.id));
  const missing = pre.quarantine.filter((q) => !present.has(q.id));
  if (missing.length > 0) await ctx.store.quarantine(missing);
  return ok({ removed, restored, quarantineRemoved, quarantineRestored: missing.length, keptEdited });
}

// ---------------------------------------------------------------- the restore point kept on this device

/*
  The pre-image is also kept in a local-only collection (never synced, never in a backup), so that leaving the page or
  closing the app does not lose the way back. One slot: the last import. It goes when the import is undone, when a newer
  import replaces it, and with the data of the device.
*/

const UNDO_ID = nameUuid("5b8f3a62-91c4-4e07-b6d2-0c7a4e19f853", "last-legacy-import");

const QuarantineEntrySchema = z.object({
  id: z.string(),
  source: z.string(),
  code: z.string(),
  reason: z.string(),
  payload: z.json(),
  quarantinedAt: z.number().int().nonnegative(),
});
const PreImageSchema = z.object({
  records: z.array(
    z.object({
      collection: z.string(),
      id: z.string(),
      before: z.object({ data: z.json(), deleted: z.boolean() }).nullable(),
      after: z.string().regex(HLC_PATTERN).optional(),
    }),
  ),
  quarantine: z.array(QuarantineEntrySchema),
});
export const LegacyUndoDataSchema = z.object({ savedAt: z.number().int().nonnegative(), sealed: z.boolean(), preImage: PreImageSchema });
export const LEGACY_UNDO_COLLECTION_SCHEMAS: CollectionSchemas = { [LEGACY_UNDO_COLLECTION]: LegacyUndoDataSchema };

export interface SavedLegacyPreImage {
  readonly savedAt: number;
  /** `false` while the import was still writing (or was interrupted): the undo then restores every planned record. */
  readonly sealed: boolean;
  readonly preImage: LegacyPreImage;
}

/** Keeps the pre-image on this device, replacing the one of the previous import. Best effort: an import never fails because this does. */
export async function saveLegacyPreImage(ctx: DataContext, pre: LegacyPreImage, sealed: boolean): Promise<boolean> {
  const written = await putRecord(ctx, { collection: LEGACY_UNDO_COLLECTION, id: UNDO_ID }, { savedAt: ctx.now(), sealed, preImage: pre as unknown as Json });
  return written.ok;
}

/** The pre-image kept by the last import, or `null`: none was kept, it was used, or it no longer reads. */
export async function loadLegacyPreImage(ctx: DataContext): Promise<SavedLegacyPreImage | null> {
  const stored = await ctx.store.get({ collection: LEGACY_UNDO_COLLECTION, id: UNDO_ID });
  if (stored === undefined || stored.deleted) return null;
  const parsed = LegacyUndoDataSchema.safeParse(stored.data);
  return parsed.success ? (parsed.data as unknown as SavedLegacyPreImage) : null;
}

export async function clearLegacyPreImage(ctx: DataContext): Promise<void> {
  await removeRecord(ctx, { collection: LEGACY_UNDO_COLLECTION, id: UNDO_ID });
}
