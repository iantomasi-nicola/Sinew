import { err, ok, type Result } from "@sinew/domain";
import type { DataContext } from "./context";
import { applyLegacyImport } from "./legacy-apply";
import { planLegacyImport } from "./legacy-import";
import type { LegacyQuarantineRow } from "./legacy-resolve";

/**
 * «Retry» of one quarantined row without reading the backup file again: the payload the quarantine kept is put back in
 * a one-row file at its own place, planned by the importer as it is now, and applied like any import (so it is idempotent,
 * never overwrites what was edited in Sinew, and the entry leaves the quarantine only if the row is accepted).
 *
 * Only rows that can be read alone have a retry: a food, a weight typed at setup, a body measurement. A meal item, a
 * recipe or a plan day needs the foods and recipes of the file around it, so for those the file is still needed.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A key shortened by `pathKey` (`~` and a fingerprint) cannot be given back to the importer as it was. */
const whole = (key: string): boolean => key.length > 0 && !key.includes("~") && !key.includes("/") && !key.includes("#");

type Mini = Readonly<Record<string, unknown>>;

function miniBackup(row: LegacyQuarantineRow): Mini | null {
  const [root, a, b] = row.path.split("/");
  if (root === "foods" && a !== undefined && b === undefined && whole(a)) return { foods: { [a]: row.entry.payload } };
  if (root === "body" && a === "w" && b !== undefined && DAY.test(b)) return { body: { w: { [b]: row.entry.payload } } };
  if (root === "body" && a === "m" && b !== undefined) {
    const [day, site] = b.split("#");
    if (day !== undefined && site !== undefined && DAY.test(day) && whole(site)) return { body: { m: { [day]: { [site]: row.entry.payload } } } };
  }
  return null;
}

/** Whether the row can be rebuilt alone. */
export const canRetryRow = (row: LegacyQuarantineRow): boolean => miniBackup(row) !== null;

export interface RetryOutcome {
  readonly outcome: "imported" | "still-waiting";
  /** Why it still waits (the importer's reason now), or an empty text when it came in. */
  readonly reason: string;
}

export type RetryError = { readonly code: "not-retryable" } | { readonly code: "write-failed"; readonly reason: string };

export async function retryQuarantineRow(ctx: DataContext, row: LegacyQuarantineRow): Promise<Result<RetryOutcome, RetryError>> {
  const mini = miniBackup(row);
  if (mini === null) return err({ code: "not-retryable" });
  const planned = planLegacyImport({ app: "Engine", version: 3, ...mini });
  if (!planned.ok) return err({ code: "write-failed", reason: planned.error.reason });
  const waiting = planned.value.quarantine.find((q) => q.path === row.path);
  if (planned.value.records.length === 0 || waiting !== undefined) return ok({ outcome: "still-waiting", reason: waiting?.reason ?? "" });
  const applied = await applyLegacyImport(ctx, planned.value);
  if (!applied.ok) return err({ code: "write-failed", reason: applied.error.reason });
  return ok({ outcome: "imported", reason: "" });
}
