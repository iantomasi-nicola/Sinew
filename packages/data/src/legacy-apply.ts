import { z } from "zod";
import { err, ok, type Result } from "@sinew/domain";
import { putRecord, type DataContext } from "./context";
import { canonicalJson, type Json } from "./json";
import { fingerprint, LEGACY_NAMESPACE, uuidV5 } from "./legacy-ids";
import type { LegacyImportPlan } from "./legacy-import";
import type { LegacyRecord } from "./legacy-plan";
import type { QuarantineEntry } from "./store";

/**
 * Writing an import plan (ADR 0005, «possesso per record»). Each planned record is compared with what
 * the store holds:
 *  - missing → created;
 *  - same data → nothing is written (importing twice leaves the store identical);
 *  - different data, and the store still holds exactly what the last import wrote → updated (the old Engine changed);
 *  - changed or deleted in Sinew, while the old row is as last imported → left alone (Sinew owns it now), counted as kept;
 *  - changed or deleted in Sinew, and the old row changed too → left alone and reported as a conflict.
 * What the last import wrote is remembered in the synced collection `legacy_imports`, one mark per record,
 * holding the fingerprint of the data written. Records go through `putRecord` (validation and the clock),
 * so the import is an ordinary local write that reaches the outbox. Each write is atomic on its own; an
 * interrupted import is completed by running it again (every step is idempotent).
 */

export const LEGACY_MARKS_COLLECTION = "legacy_imports";

/** The mark of an imported record: which legacy row it came from and the fingerprint of the data written. */
export const LegacyMarkSchema = z.object({
  collection: z.string(),
  id: z.string(),
  legacyPath: z.string(),
  fingerprint: z.string(),
});

/** The collection name marks use for a quarantine entry the person chose to ignore (the id is the entry's own). */
export const QUARANTINE_MARK_COLLECTION = "quarantine";

export interface LegacyConflict {
  readonly collection: string;
  readonly id: string;
  readonly legacyPath: string;
  readonly reason: "edited-in-sinew" | "deleted-in-sinew";
  /** The data the old Engine row would have written: kept in the quarantine so the person can still take it. */
  readonly incoming: Json;
}

export interface LegacyApplySummary {
  readonly dryRun: boolean;
  readonly created: number;
  readonly updated: number;
  readonly unchanged: number;
  /** Records changed or deleted in Sinew whose old row did not change since the last import: Sinew's version stays, nothing to decide. */
  readonly keptSinew: number;
  readonly conflicts: readonly LegacyConflict[];
  /** Quarantine entries added now; those already there from an earlier import are not added again. */
  readonly quarantined: number;
  /** Quarantine entries of an earlier import whose row has now become a record at the same legacy path: they leave the quarantine. */
  readonly released: number;
  /** Records an earlier import created whose row is no longer in this file. They are kept, never deleted. */
  readonly orphans: readonly { readonly collection: string; readonly id: string; readonly legacyPath: string }[];
}

export type LegacyApplyError = { readonly code: "write-failed"; readonly collection: string; readonly id: string; readonly reason: string };

export const markId = (collection: string, id: string): string => uuidV5(LEGACY_NAMESPACE, `mark\u0000${collection}\u0000${id}`);
export const quarantineId = (path: string): string => uuidV5(LEGACY_NAMESPACE, `quarantine\u0000${path}`);
export const conflictId = (collection: string, id: string): string => uuidV5(LEGACY_NAMESPACE, `conflict\u0000${collection}\u0000${id}`);
export const fingerprintOf = (data: Json): string => fingerprint(canonicalJson(data));

/** The quarantine entry that keeps a conflict: Sinew's record stays as it is, the old row's version waits here for a decision. */
function conflictEntry(c: LegacyConflict, now: number): QuarantineEntry {
  return {
    id: conflictId(c.collection, c.id),
    source: "backup",
    code: "import-conflict",
    reason: `old Engine ${c.legacyPath}: ${c.reason === "deleted-in-sinew" ? "deleted in Sinew while the old row changed" : "edited in Sinew while the old row changed"}`,
    payload: { collection: c.collection, id: c.id, legacyPath: c.legacyPath, reason: c.reason, incoming: c.incoming },
    quarantinedAt: now,
  };
}

type Decision = "create" | "update" | "unchanged" | "kept" | LegacyConflict["reason"];

async function decide(ctx: DataContext, r: LegacyRecord): Promise<Decision> {
  const current = await ctx.store.get({ collection: r.collection, id: r.id });
  if (current === undefined) return "create";
  if (!current.deleted && canonicalJson(current.data) === canonicalJson(r.data)) return "unchanged";
  const mark = await ctx.store.get({ collection: LEGACY_MARKS_COLLECTION, id: markId(r.collection, r.id) });
  const parsed = mark === undefined || mark.deleted ? undefined : LegacyMarkSchema.safeParse(mark.data);
  // Deleted, and no live mark says an import wrote it: it was taken back by an undo of the import (ids are derived from the legacy path, so Sinew never made it itself).
  if (current.deleted && parsed === undefined) return "create";
  const lastImported = parsed?.success === true ? parsed.data.fingerprint : null;
  // The old row is as it was last imported: whatever Sinew did to the record since is the newer intent.
  if (lastImported === fingerprintOf(r.data)) return "kept";
  if (current.deleted) return "deleted-in-sinew";
  return lastImported === fingerprintOf(current.data) ? "update" : "edited-in-sinew";
}

export interface LegacyApplyOptions {
  readonly dryRun?: boolean;
  /** Called after every `progressEvery` records and once at the end: how many records of the plan are done. The importer reports its own progress. */
  readonly onProgress?: (done: number, total: number) => void;
  /** Records between two reports (default 150). */
  readonly progressEvery?: number;
  /** Awaited after each report: lets the caller breathe (the screen paints between two slices). */
  readonly pause?: () => Promise<void>;
  /** Aborting stops at the next report: every record already written stays (each write is atomic and idempotent), and running again completes the rest. */
  readonly signal?: AbortSignal;
}

const DEFAULT_PROGRESS_EVERY = 150;

/**
 * Writes `plan` into the store, or with `dryRun` only says what it would do. When it is stopped through `signal` the summary
 * counts what was written so far, with no quarantine and no orphans (both need the whole plan): the next run writes them.
 */
export async function applyLegacyImport(
  ctx: DataContext,
  plan: LegacyImportPlan,
  options: LegacyApplyOptions = {},
): Promise<Result<LegacyApplySummary, LegacyApplyError>> {
  const dryRun = options.dryRun === true;
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  let keptSinew = 0;
  let released = 0;
  const conflicts: LegacyConflict[] = [];
  const planned = new Set<string>();
  const held = new Set<string>(plan.records.length === 0 ? [] : (await ctx.store.listQuarantine()).map((q) => q.id));

  const every = Math.max(1, options.progressEvery ?? DEFAULT_PROGRESS_EVERY);
  const total = plan.records.length;
  for (const [index, r] of plan.records.entries()) {
    if (index % every === 0) {
      if (index > 0) {
        options.onProgress?.(index, total);
        await options.pause?.();
      }
      if (options.signal?.aborted === true) return ok({ dryRun, created, updated, unchanged, keptSinew, conflicts, quarantined: 0, released, orphans: [] });
    }
    planned.add(markId(r.collection, r.id));
    const decision = await decide(ctx, r);
    if (decision === "deleted-in-sinew" || decision === "edited-in-sinew") {
      const conflict: LegacyConflict = { collection: r.collection, id: r.id, legacyPath: r.legacyPath, reason: decision, incoming: r.data };
      conflicts.push(conflict);
      if (!dryRun) {
        const entry = conflictEntry(conflict, ctx.now());
        const before = (await ctx.store.listQuarantine()).find((q) => q.id === entry.id);
        // The same conflict seen again is not written again (the first time it was found stays).
        if (before === undefined || canonicalJson(before.payload) !== canonicalJson(entry.payload)) await ctx.store.quarantine([entry]);
      }
      continue;
    }
    if (decision === "kept") {
      keptSinew += 1;
      continue;
    }
    if (decision === "unchanged") unchanged += 1;
    else if (decision === "create") created += 1;
    else updated += 1;
    const resolvedHere = held.has(quarantineId(r.legacyPath));
    if (resolvedHere) released += 1;
    if (dryRun) continue;
    if (resolvedHere) await ctx.store.removeQuarantine(quarantineId(r.legacyPath));
    if (decision !== "unchanged") {
      const written = await putRecord(ctx, { collection: r.collection, id: r.id }, r.data);
      if (!written.ok) return err({ code: "write-failed", collection: r.collection, id: r.id, reason: written.error.code === "invalid-record" ? written.error.reason : written.error.code });
    }
    // The mark follows the record: a crash in between is repaired by the next run (the data is then unchanged).
    const mark: Json = { collection: r.collection, id: r.id, legacyPath: r.legacyPath, fingerprint: fingerprintOf(r.data) };
    const key = { collection: LEGACY_MARKS_COLLECTION, id: markId(r.collection, r.id) };
    const stored = await ctx.store.get(key);
    if (stored === undefined || stored.deleted || canonicalJson(stored.data) !== canonicalJson(mark)) {
      const written = await putRecord(ctx, key, mark);
      if (!written.ok) return err({ code: "write-failed", collection: key.collection, id: key.id, reason: written.error.code });
    }
  }

  options.onProgress?.(total, total);
  const marks = (await ctx.store.list(LEGACY_MARKS_COLLECTION)).filter((m) => !m.deleted);
  const orphans = marks
    .filter((m) => !planned.has(m.id))
    .map((m) => LegacyMarkSchema.safeParse(m.data))
    .flatMap((p) => (p.success && p.data.collection !== QUARANTINE_MARK_COLLECTION ? [{ collection: p.data.collection, id: p.data.id, legacyPath: p.data.legacyPath }] : []));
  // A quarantine entry the person ignored stays ignored while the old row is as it was when they ignored it.
  const ignored = new Map<string, string>();
  for (const m of marks) {
    const parsed = LegacyMarkSchema.safeParse(m.data);
    if (parsed.success && parsed.data.collection === QUARANTINE_MARK_COLLECTION) ignored.set(parsed.data.id, parsed.data.fingerprint);
  }

  const present = new Set((await ctx.store.listQuarantine()).map((q) => q.id));
  const fresh: QuarantineEntry[] = [];
  for (const q of plan.quarantine) {
    const id = quarantineId(q.path);
    if (present.has(id)) continue;
    if (ignored.get(id) === fingerprintOf(q.payload)) continue;
    present.add(id);
    fresh.push({ id, source: "backup", code: "invalid-record", reason: `old Engine ${q.path}: ${q.reason}`, payload: q.payload, quarantinedAt: ctx.now() });
  }
  if (!dryRun && fresh.length > 0) await ctx.store.quarantine(fresh);

  return ok({ dryRun, created, updated, unchanged, keptSinew, conflicts, quarantined: fresh.length, released, orphans });
}
