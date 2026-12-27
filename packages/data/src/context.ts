import { compareHlc, hlcWall, type Clock } from "./hlc";
import { err, ok, type Result } from "@sinew/domain";
import { validateRecord, type CollectionSchemas, type RecordKey, type StoredRecord } from "./record";
import type { Json } from "./json";
import { SchemasNotLoadedError } from "./lazy-schemas";
import type { LocalStore, WriteOutcome } from "./store";

/**
 * Everything the data layer takes from the outside, so the core stays
 * deterministic: time, ids, randomness and the clock all arrive from the caller.
 */
export interface DataContext {
  readonly store: LocalStore;
  readonly clock: Clock;
  /** A fresh lowercase UUID. */
  readonly newId: () => string;
  /** Epoch ms. */
  readonly now: () => number;
  /** Cryptographically secure random bytes (salts, IVs). */
  readonly randomBytes: (length: number) => Uint8Array<ArrayBuffer>;
  readonly schemas?: CollectionSchemas;
  /** When `schemas` arrive on demand (`createLazySchemas`): resolves once they are usable. Every entry point that validates awaits it first. */
  readonly loadSchemas?: () => Promise<void>;
}

/** Wait until the collection schemas are usable (immediately when they were given whole). */
export async function ensureSchemas(ctx: DataContext): Promise<void> {
  await ctx.loadSchemas?.();
}

/**
 * A stamp further ahead than this is refused when it enters from a backup or
 * the network (the server itself refuses 60 s; this is defence in depth for
 * files). One such stamp would drag the local clock into the future and every
 * later write would be rejected by the server.
 */
export const MAX_FUTURE_STAMP_MS = 24 * 60 * 60 * 1000;

/**
 * Schema validation plus the clock-poisoning guard: the single gate for records from outside. It never throws:
 * an exception raised while checking (a collection schema that throws, a limit missed) is an invalid record
 * like any other, so the caller quarantines the row and goes on with the others.
 */
export function checkRecord(ctx: DataContext, input: unknown): Result<StoredRecord, string> {
  let checked: Result<StoredRecord, string>;
  try {
    checked = validateRecord(input, ctx.schemas);
  } catch (cause) {
    // A schema that was not loaded is the caller's bug, not a bad record: quarantining the row would lose good data.
    if (cause instanceof SchemasNotLoadedError) throw cause;
    return err(`validation failed: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  if (!checked.ok) return checked;
  if (hlcWall(checked.value.hlc) > ctx.now() + MAX_FUTURE_STAMP_MS) return err("hlc: stamp is more than 24 hours in the future");
  return checked;
}

/** After a restart (or a restore) the clock must not issue a stamp below what the archive already holds. */
export async function seedClock(ctx: DataContext): Promise<void> {
  const highest = await ctx.store.maxHlc();
  if (highest !== null) ctx.clock.observe(highest);
}

export type WriteError = { readonly code: "invalid-record"; readonly reason: string } | { readonly code: "stale" } | { readonly code: "not-found" } | { readonly code: "storage-full" };

/** The device refused the write for lack of space (`StorageFullError`); named, so this file does not import the IndexedDB store. */
const isStorageFull = (error: unknown): boolean => error instanceof Error && error.name === "StorageFullError";

/** `store.write`, with a device out of space turned into a value: nothing was written, and the caller says so instead of throwing past its own error path. */
async function writeAll(store: LocalStore, records: readonly StoredRecord[]): Promise<readonly WriteOutcome[] | "storage-full"> {
  try {
    return await store.write(records);
  } catch (error) {
    if (isStorageFull(error)) return "storage-full";
    throw error;
  }
}

/**
 * Create or replace a record. A record of a local-only collection (`store.localOnly`) is stored on this device
 * only: it never reaches the outbox. The stamp comes from the clock, so the write always wins locally. */
export async function putRecord(ctx: DataContext, key: RecordKey, data: Json): Promise<Result<StoredRecord, WriteError>> {
  await ensureSchemas(ctx);
  const checked = validateRecord({ ...key, data, hlc: ctx.clock.tick(), deleted: false }, ctx.schemas);
  if (!checked.ok) return err({ code: "invalid-record", reason: checked.error });
  const outcomes = await writeAll(ctx.store, [checked.value]);
  if (outcomes === "storage-full") return err({ code: "storage-full" });
  return outcomes[0] === "written" ? ok(checked.value) : err({ code: "stale" });
}

/**
 * Create or replace several records as ONE operation (for example a meal log entry and the stock movements it causes):
 * every record is checked first and, if any is invalid, nothing is written; otherwise the store writes them together.
 * Each record gets its own, increasing stamp. Order is kept.
 */
export async function putRecords(ctx: DataContext, items: readonly { readonly key: RecordKey; readonly data: Json }[]): Promise<Result<StoredRecord[], WriteError>> {
  await ensureSchemas(ctx);
  const checked: StoredRecord[] = [];
  for (const [i, item] of items.entries()) {
    const one = validateRecord({ ...item.key, data: item.data, hlc: ctx.clock.tick(), deleted: false }, ctx.schemas);
    if (!one.ok) return err({ code: "invalid-record", reason: `#${i + 1}: ${one.error}` });
    checked.push(one.value);
  }
  if (checked.length === 0) return ok([]);
  // All or nothing for staleness too: a record whose stored version is newer (stamped ahead of this clock) would be
  // skipped by the store while the others are written. Look first, write only if every record wins.
  const current = await Promise.all(checked.map((r) => ctx.store.get(r)));
  if (current.some((stored, i) => stored !== undefined && compareHlc((checked[i] as StoredRecord).hlc, stored.hlc) <= 0)) return err({ code: "stale" });
  const outcomes = await writeAll(ctx.store, checked);
  if (outcomes === "storage-full") return err({ code: "storage-full" });
  return outcomes.every((o) => o === "written") ? ok(checked) : err({ code: "stale" });
}

/**
 * Replace some records and delete others as ONE operation (merging two foods: the records that pointed at one now point at the other,
 * and the first is deleted). Same guarantees as `putRecords`: every record is checked and none is stale, or nothing is written. A key to
 * delete that is already gone is left alone (nothing to forget); one that is also in `puts` is refused as invalid.
 */
export async function commitRecords(
  ctx: DataContext,
  change: { readonly puts: readonly { readonly key: RecordKey; readonly data: Json }[]; readonly removes: readonly RecordKey[] },
): Promise<Result<StoredRecord[], WriteError>> {
  await ensureSchemas(ctx);
  const named = (key: RecordKey): string => `${key.collection}/${key.id}`;
  const putNames = new Set(change.puts.map((p) => named(p.key)));
  const checked: StoredRecord[] = [];
  for (const [i, item] of change.puts.entries()) {
    const one = validateRecord({ ...item.key, data: item.data, hlc: ctx.clock.tick(), deleted: false }, ctx.schemas);
    if (!one.ok) return err({ code: "invalid-record", reason: `#${i + 1}: ${one.error}` });
    checked.push(one.value);
  }
  for (const key of change.removes) {
    if (putNames.has(named(key))) return err({ code: "invalid-record", reason: `${named(key)} is written and deleted at once` });
    const current = await ctx.store.get(key);
    if (current === undefined || current.deleted) continue;
    checked.push({ collection: key.collection, id: key.id, data: null, hlc: ctx.clock.tick(), deleted: true });
  }
  if (checked.length === 0) return ok([]);
  const current = await Promise.all(checked.map((r) => ctx.store.get(r)));
  if (current.some((stored, i) => stored !== undefined && compareHlc((checked[i] as StoredRecord).hlc, stored.hlc) <= 0)) return err({ code: "stale" });
  const outcomes = await writeAll(ctx.store, checked);
  if (outcomes === "storage-full") return err({ code: "storage-full" });
  return outcomes.every((o) => o === "written") ? ok(checked) : err({ code: "stale" });
}

/**
 * Delete by writing a tombstone (a newer version), never by erasing the row: other devices must learn of it.
 * In a local-only collection nobody else has to learn of it: the store deletes the row for good, and the returned
 * tombstone is only the receipt of the deletion.
 */
export async function removeRecord(ctx: DataContext, key: RecordKey): Promise<Result<StoredRecord, WriteError>> {
  const current = await ctx.store.get(key);
  if (current === undefined || current.deleted) return err({ code: "not-found" });
  const tombstone: StoredRecord = { ...key, data: null, hlc: ctx.clock.tick(), deleted: true };
  const outcomes = await writeAll(ctx.store, [tombstone]);
  if (outcomes === "storage-full") return err({ code: "storage-full" });
  return outcomes[0] === "written" ? ok(tombstone) : err({ code: "stale" });
}
