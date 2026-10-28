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

export interface LegacyConflict {
  readonly collection: string;
  readonly id: string;
  readonly legacyPath: string;
  readonly reason: "edited-in-sinew" | "deleted-in-sinew";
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
  /** Records an earlier import created whose row is no longer in this file. They are kept, never deleted. */
  readonly orphans: readonly { readonly collection: string; readonly id: string; readonly legacyPath: string }[];
}

export type LegacyApplyError = { readonly code: "write-failed"; readonly collection: string; readonly id: string; readonly reason: string };

const markId = (collection: string, id: string): string => uuidV5(LEGACY_NAMESPACE, `mark\u0000${collection}\u0000${id}`);
const quarantineId = (path: string): string => uuidV5(LEGACY_NAMESPACE, `quarantine\u0000${path}`);
const fingerprintOf = (data: Json): string => fingerprint(canonicalJson(data));

type Decision = "create" | "update" | "unchanged" | "kept" | LegacyConflict["reason"];

async function decide(ctx: DataContext, r: LegacyRecord): Promise<Decision> {
  const current = await ctx.store.get({ collection: r.collection, id: r.id });
  if (current === undefined) return "create";
  if (!current.deleted && canonicalJson(current.data) === canonicalJson(r.data)) return "unchanged";
  const mark = await ctx.store.get({ collection: LEGACY_MARKS_COLLECTION, id: markId(r.collection, r.id) });
  const parsed = mark === undefined || mark.deleted ? undefined : LegacyMarkSchema.safeParse(mark.data);
  const lastImported = parsed?.success === true ? parsed.data.fingerprint : null;
  // The old row is as it was last imported: whatever Sinew did to the record since is the newer intent.
  if (lastImported === fingerprintOf(r.data)) return "kept";
  if (current.deleted) return "deleted-in-sinew";
  return lastImported === fingerprintOf(current.data) ? "update" : "edited-in-sinew";
}

/** Writes `plan` into the store, or with `dryRun` only says what it would do. */
export async function applyLegacyImport(
  ctx: DataContext,
  plan: LegacyImportPlan,
  options: { readonly dryRun?: boolean } = {},
): Promise<Result<LegacyApplySummary, LegacyApplyError>> {
  const dryRun = options.dryRun === true;
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  let keptSinew = 0;
  const conflicts: LegacyConflict[] = [];
  const planned = new Set<string>();

  for (const r of plan.records) {
    planned.add(markId(r.collection, r.id));
    const decision = await decide(ctx, r);
    if (decision === "deleted-in-sinew" || decision === "edited-in-sinew") {
      conflicts.push({ collection: r.collection, id: r.id, legacyPath: r.legacyPath, reason: decision });
      continue;
    }
    if (decision === "kept") {
      keptSinew += 1;
      continue;
    }
    if (decision === "unchanged") unchanged += 1;
    else if (decision === "create") created += 1;
    else updated += 1;
    if (dryRun) continue;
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

  const orphans = (await ctx.store.list(LEGACY_MARKS_COLLECTION))
    .filter((m) => !planned.has(m.id))
    .map((m) => LegacyMarkSchema.safeParse(m.data))
    .flatMap((p) => (p.success ? [{ collection: p.data.collection, id: p.data.id, legacyPath: p.data.legacyPath }] : []));

  const present = new Set((await ctx.store.listQuarantine()).map((q) => q.id));
  const fresh: QuarantineEntry[] = [];
  for (const q of plan.quarantine) {
    const id = quarantineId(q.path);
    if (present.has(id)) continue;
    present.add(id);
    fresh.push({ id, source: "backup", code: "invalid-record", reason: `old Engine ${q.path}: ${q.reason}`, payload: q.payload, quarantinedAt: ctx.now() });
  }
  if (!dryRun && fresh.length > 0) await ctx.store.quarantine(fresh);

  return ok({ dryRun, created, updated, unchanged, keptSinew, conflicts, quarantined: fresh.length, orphans });
}
