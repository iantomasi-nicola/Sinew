import { err, ok, type Result } from "@sinew/domain";
import { putRecord, removeRecord, type DataContext } from "./context";
import { canonicalJson, type Json } from "./json";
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

export async function undoLegacyImport(ctx: DataContext, pre: LegacyPreImage): Promise<Result<LegacyUndoSummary, LegacyUndoError>> {
  let removed = 0;
  let restored = 0;
  for (const r of pre.records) {
    const key = { collection: r.collection, id: r.id };
    const current = await ctx.store.get(key);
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
  return ok({ removed, restored, quarantineRemoved, quarantineRestored: missing.length });
}
