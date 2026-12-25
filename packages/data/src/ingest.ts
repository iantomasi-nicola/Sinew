import { checkRecord, ensureSchemas, type DataContext } from "./context";
import { compareHlc } from "./hlc";
import { toJson } from "./json";
import { err, ok, type Result } from "@sinew/domain";
import type { StoredRecord } from "./record";
import type { QuarantineCode, QuarantineEntry, QuarantineSource } from "./store";

/** The entry for an input that failed validation, with the payload exactly as it arrived. */
export function quarantineEntry(
  ctx: DataContext,
  source: QuarantineSource,
  code: QuarantineCode,
  reason: string,
  payload: unknown,
): QuarantineEntry {
  return { id: ctx.newId(), source, code, reason, payload: toJson(payload), quarantinedAt: ctx.now() };
}

export interface IngestSummary {
  readonly applied: number;
  readonly ignored: number;
  readonly quarantined: number;
}

export type IngestError = { readonly code: "invalid-cursor" };

/**
 * Rows from a pull. Valid ones are applied (idempotent, last-writer-wins) and
 * the cursor advances in the same transaction; invalid ones go to quarantine.
 * A row of a local-only collection is refused the same way (see `StoreOptions`). The cursor advances past quarantined rows too: one bad row must not make the
 * device pull the same page forever. It stays visible and recoverable.
 */
export async function ingestRemote(ctx: DataContext, rows: readonly unknown[], cursor?: number): Promise<Result<IngestSummary, IngestError>> {
  if (cursor !== undefined && !(Number.isSafeInteger(cursor) && cursor >= 0)) return err({ code: "invalid-cursor" });
  await ensureSchemas(ctx);
  const valid: StoredRecord[] = [];
  const refused: QuarantineEntry[] = [];
  rows.forEach((row, index) => {
    const checked = checkRecord(ctx, row);
    if (checked.ok && ctx.store.localOnly.has(checked.value.collection)) {
      // The server is not trusted for data that lives only on this device: the row is kept for inspection, never applied.
      refused.push(quarantineEntry(ctx, "remote", "invalid-record", `rows[${index}]: collection "${checked.value.collection}" is local-only and is not accepted from the server`, row));
    } else if (checked.ok) valid.push(checked.value);
    else refused.push(quarantineEntry(ctx, "remote", "invalid-record", `rows[${index}]: ${checked.error}`, row));
  });
  // Quarantine first: if applying fails afterwards the rows are not lost, and the page is simply pulled again.
  if (refused.length > 0) await ctx.store.quarantine(refused);
  const outcome = await ctx.store.applyRemote(valid, cursor);
  // Later local writes must order after everything just seen.
  const newest = valid.map((r) => r.hlc).reduce<string | null>((max, hlc) => (max === null || compareHlc(hlc, max) > 0 ? hlc : max), null);
  if (newest !== null) ctx.clock.observe(newest);
  return ok({ applied: outcome.applied, ignored: outcome.ignored, quarantined: refused.length });
}

export type RecoverError =
  | { readonly code: "not-found" }
  | { readonly code: "not-recoverable"; readonly reason: string }
  | { readonly code: "invalid-record"; readonly reason: string };

/**
 * Take a quarantined row back into the store, either as it was (the schema may
 * have been fixed since) or corrected by the caller. Rows from the network are
 * applied like any pull; rows from a backup are written locally, so they also
 * reach the outbox. An entry for a whole file cannot be recovered row by row:
 * the file is fixed and imported again.
 */
export async function recoverQuarantined(ctx: DataContext, id: string, corrected?: unknown): Promise<Result<StoredRecord, RecoverError>> {
  const entry = (await ctx.store.listQuarantine()).find((e) => e.id === id);
  if (entry === undefined) return err({ code: "not-found" });
  if (entry.code !== "invalid-record") return err({ code: "not-recoverable", reason: `${entry.code}: re-import the corrected file` });
  await ensureSchemas(ctx);
  const checked = checkRecord(ctx, corrected === undefined ? entry.payload : corrected);
  if (!checked.ok) return err({ code: "invalid-record", reason: checked.error });
  if (entry.source === "remote" && ctx.store.localOnly.has(checked.value.collection)) {
    return err({ code: "not-recoverable", reason: `${checked.value.collection} is local-only: the server cannot write it` });
  }
  if (entry.source === "remote") await ctx.store.applyRemote([checked.value]);
  else await ctx.store.write([checked.value]);
  ctx.clock.observe(checked.value.hlc);
  // Removed last: a crash in between leaves the entry, and recovering again is idempotent.
  await ctx.store.removeQuarantine(id);
  return ok(checked.value);
}
