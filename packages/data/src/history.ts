import { err, ok, type Result } from "@sinew/domain";
import { z } from "zod";
import { HISTORY_COLLECTION } from "./local-names";
import { putRecord, type DataContext, type WriteError } from "./context";
import { HLC_PATTERN } from "./hlc";
import { canonicalJson, type Json } from "./json";
import { nameUuid } from "./name-uuid";
import type { CollectionSchemas, RecordKey, StoredRecord } from "./record";
import { COLLECTION_NAME_PATTERN, type LocalStore } from "./store";

/*
  Change history per record (V1.6). The archive keeps only the latest version of a record, so before a newer version
  replaces one, the old one is saved here: one local-only record per data item (`record_history`), newest first, at most
  `MAX_HISTORY_VERSIONS`. It is a fact about THIS device, like the restore points: it never reaches the outbox or the server
  and is not in a backup (a backup holds the records; the history rebuilds from use). `eraseAll` empties it with the rest.
  It is best effort: if saving a version fails, the write that caused it stays done and nobody is told it failed.
*/

export { HISTORY_COLLECTION };
export const MAX_HISTORY_VERSIONS = 20;

/** Fixed forever: it makes the id of a history record a function of the record it belongs to. */
const HISTORY_NAMESPACE = "7c1e5a40-2b9d-4f63-8a17-5d0e9b3c6f82";

const VersionSchema = z.object({ hlc: z.string().regex(HLC_PATTERN), savedAt: z.number().int().nonnegative(), data: z.json() as z.ZodType<Json> });
export const HistoryDataSchema = z.object({
  collection: z.string().regex(COLLECTION_NAME_PATTERN),
  recordId: z.uuid(),
  versions: z.array(VersionSchema).min(1).max(MAX_HISTORY_VERSIONS),
});
export type HistoryData = z.infer<typeof HistoryDataSchema>;
export type HistoryVersion = z.infer<typeof VersionSchema>;

export const HISTORY_COLLECTION_SCHEMAS: CollectionSchemas = { [HISTORY_COLLECTION]: HistoryDataSchema };

const historyKey = (key: RecordKey): RecordKey => ({ collection: HISTORY_COLLECTION, id: nameUuid(HISTORY_NAMESPACE, `${key.collection}/${key.id}`) });

async function readOne(store: LocalStore, key: RecordKey): Promise<HistoryData | undefined> {
  const stored = await store.get(historyKey(key));
  if (stored === undefined || stored.deleted) return undefined;
  const parsed = HistoryDataSchema.safeParse(stored.data);
  return parsed.success ? parsed.data : undefined;
}

async function capture(store: LocalStore, now: () => number, previous: StoredRecord, next: StoredRecord): Promise<void> {
  if (previous.deleted) return;
  if (!next.deleted && canonicalJson(previous.data) === canonicalJson(next.data)) return;
  try {
    const held = await readOne(store, previous);
    const versions = [{ hlc: previous.hlc, savedAt: now(), data: previous.data }, ...(held?.versions ?? []).filter((v) => v.hlc !== previous.hlc)].slice(0, MAX_HISTORY_VERSIONS);
    const data: HistoryData = { collection: previous.collection, recordId: previous.id, versions };
    await store.write([{ ...historyKey(previous), data: data as unknown as Json, hlc: next.hlc, deleted: false }]);
  } catch {
    // Best effort, as said above: the user's own write is already done.
  }
}

/**
 * The same store, saving the version that a write or a pull replaces. The store must have `HISTORY_COLLECTION` among its
 * local-only collections, or the history would travel to the server.
 */
export function withHistory<S extends LocalStore>(store: S, now: () => number): S {
  if (!store.localOnly.has(HISTORY_COLLECTION)) throw new Error(`${HISTORY_COLLECTION} must be a local-only collection of the store`);
  const tracked = (r: { readonly collection: string }): boolean => !store.localOnly.has(r.collection);
  const wrappers: Record<string, unknown> = {
    async write(records: readonly StoredRecord[]) {
      const before = new Map<string, StoredRecord | undefined>();
      for (const r of records) if (tracked(r)) before.set(`${r.collection}/${r.id}`, await store.get(r));
      const outcomes = await store.write(records);
      for (const [i, r] of records.entries()) {
        const previous = before.get(`${r.collection}/${r.id}`);
        if (outcomes[i] === "written" && previous !== undefined) await capture(store, now, previous, r);
      }
      return outcomes;
    },
    async applyRemote(rows: readonly StoredRecord[], cursor?: number) {
      const before = new Map<string, StoredRecord>();
      for (const r of rows) {
        const current = tracked(r) ? await store.get(r) : undefined;
        if (current !== undefined) before.set(`${r.collection}/${r.id}`, current);
      }
      const outcome = await store.applyRemote(rows, cursor);
      for (const previous of before.values()) {
        const current = await store.get(previous);
        if (current !== undefined && current.hlc !== previous.hlc) await capture(store, now, previous, current);
      }
      return outcome;
    },
  };
  return new Proxy(store, {
    get(target, property, receiver) {
      if (typeof property === "string" && Object.hasOwn(wrappers, property)) return wrappers[property];
      return Reflect.get(target, property, receiver) as unknown;
    },
  });
}

// ------------------------------------------------------------------------------------------------------------- reading

export interface RecordHistory extends HistoryData {
  /** The record as it is now (a tombstone when it was deleted), `undefined` when the archive no longer has it. */
  readonly current: StoredRecord | undefined;
}

/** Every record that has saved versions, most recently changed first. */
export async function listHistories(store: LocalStore): Promise<readonly HistoryData[]> {
  const rows = await store.list(HISTORY_COLLECTION);
  const found: HistoryData[] = [];
  for (const row of rows) {
    const parsed = HistoryDataSchema.safeParse(row.data);
    if (parsed.success) found.push(parsed.data);
  }
  return found.sort((a, b) => (b.versions[0]?.savedAt ?? 0) - (a.versions[0]?.savedAt ?? 0));
}

export async function readHistory(store: LocalStore, key: RecordKey): Promise<RecordHistory | undefined> {
  const held = await readOne(store, key);
  return held === undefined ? undefined : { ...held, current: await store.get(key) };
}

export type RestoreVersionError = WriteError | { readonly code: "version-not-found" };

/**
 * Put a saved version back as the newest one. It is an ordinary write (new stamp, goes to the outbox, checked by the
 * collection's schema: an old shape the app no longer accepts is refused, not forced), so the version it replaces is saved
 * in turn: a restore can itself be undone from the history.
 */
export async function restoreVersion(ctx: DataContext, key: RecordKey, hlc: string): Promise<Result<StoredRecord, RestoreVersionError>> {
  const held = await readOne(ctx.store, key);
  const version = held?.versions.find((v) => v.hlc === hlc);
  if (version === undefined) return err({ code: "version-not-found" });
  const written = await putRecord(ctx, key, version.data);
  return written.ok ? ok(written.value) : written;
}
