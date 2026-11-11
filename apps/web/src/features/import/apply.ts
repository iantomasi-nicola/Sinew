import { applyLegacyImport, type DataContext, type LegacyApplyError, type LegacyApplySummary, type LegacyImportPlan } from "@sinew/data";
import { err, ok, type Result } from "@sinew/domain";

export interface ChunkOptions {
  readonly dryRun?: boolean;
  /** Records written between two reports of progress (and two breaths for the screen). */
  readonly chunkSize?: number;
  readonly onProgress?: (done: number, total: number) => void;
  /** Aborting stops after the slice being written: what is written stays, nothing is half-written, and running again completes it. */
  readonly signal?: AbortSignal;
}

const DEFAULT_CHUNK = 150;

/** Lets the browser paint between two chunks, so a progress bar moves instead of freezing. */
const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * `applyLegacyImport` in slices of the plan's records, to show progress. It adds no rule of its own: every slice goes through the
 * same function, which is idempotent per record, so an interruption is repaired by running again. The totals are the sum of the slices;
 * an orphan is a mark absent from EVERY slice (a record planned in another slice is not one), and the quarantine is written last, once.
 */
export async function applyInChunks(ctx: DataContext, plan: LegacyImportPlan, options: ChunkOptions = {}): Promise<Result<LegacyApplySummary, LegacyApplyError>> {
  const size = Math.max(1, options.chunkSize ?? DEFAULT_CHUNK);
  const dryRun = options.dryRun === true;
  const total = plan.records.length;
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  let keptSinew = 0;
  let released = 0;
  const conflicts: LegacyApplySummary["conflicts"][number][] = [];
  let orphans: LegacyApplySummary["orphans"][number][] | null = null;

  for (let start = 0; start < total; start += size) {
    if (options.signal?.aborted === true) break;
    const part = await applyLegacyImport(ctx, { ...plan, records: plan.records.slice(start, start + size), quarantine: [] }, { dryRun });
    if (!part.ok) return err(part.error);
    created += part.value.created;
    updated += part.value.updated;
    unchanged += part.value.unchanged;
    keptSinew += part.value.keptSinew;
    released += part.value.released;
    conflicts.push(...part.value.conflicts);
    const ids = new Set(part.value.orphans.map((o) => `${o.collection}\u0000${o.id}`));
    orphans = orphans === null ? [...part.value.orphans] : orphans.filter((o) => ids.has(`${o.collection}\u0000${o.id}`));
    options.onProgress?.(Math.min(start + size, total), total);
    await breathe();
  }

  // Interrupted: no quarantine and no orphans (both need the whole plan); the next run writes them.
  if (options.signal?.aborted === true) return ok({ dryRun, created, updated, unchanged, keptSinew, conflicts, quarantined: 0, released, orphans: [] });
  // The quarantine (and, when no record was planned, the orphans) come from a last call with no records.
  const last = await applyLegacyImport(ctx, { ...plan, records: [] }, { dryRun });
  if (!last.ok) return err(last.error);
  const finalOrphans = orphans ?? last.value.orphans;
  if (total === 0) options.onProgress?.(0, 0);
  return ok({ dryRun, created, updated, unchanged, keptSinew, conflicts, quarantined: last.value.quarantined, released, orphans: finalOrphans });
}
