import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction, type StoreNames } from "idb";
import { compareHlc } from "./hlc";
import type { StoredRecord } from "./record";
import { localOnlySet, type LocalStore, type NewRestorePoint, type QuarantineEntry, type Restamp, type RestorePoint, type RestorePointSummary, type Snapshot, type StoreOptions, type WriteOutcome } from "./store";

/**
 * The only file that touches IndexedDB. Layout (version 1):
 * - `records`: the archive, keyed by [collection, id];
 * - `outbox`: the latest unconfirmed version per key, same key;
 * - `meta`: the pull cursor;
 * - `quarantine`, `restorePoints`, `secrets`: not synced, not in backups.
 *
 * Local-only collections (see `StoreOptions`) live in `records` like the others, so declaring one needs no schema
 * change and the version stays 1: the store filters them out of everything that is synced, saved or exported.
 */
interface SinewDb extends DBSchema {
  records: { key: [string, string]; value: StoredRecord; indexes: { byCollection: string; byHlc: string } };
  outbox: { key: [string, string]; value: StoredRecord; indexes: { byHlc: string } };
  meta: { key: string; value: { key: string; value: number } };
  quarantine: { key: string; value: QuarantineEntry };
  restorePoints: { key: string; value: RestorePoint };
  secrets: { key: string; value: { name: string; value: string } };
}

type Db = IDBPDatabase<SinewDb>;
type Names = StoreNames<SinewDb>;

const CURSOR_KEY = "cursor";

const cursorOf = async (meta: { get(key: string): Promise<{ value: number } | undefined> }): Promise<number> => (await meta.get(CURSOR_KEY))?.value ?? 0;

const keyOf = (r: { collection: string; id: string }): [string, string] => [r.collection, r.id];

/**
 * Run `work` in one read-write transaction. A failure inside `work` (even a
 * synchronous exception, which would otherwise let IndexedDB commit what was
 * already written) aborts the transaction and is rethrown: all or nothing.
 */
async function inTransaction<N extends Names, T>(
  db: Db,
  names: readonly N[],
  work: (tx: IDBPTransaction<SinewDb, N[], "readwrite">) => Promise<T>,
): Promise<T> {
  const tx = db.transaction([...names], "readwrite");
  try {
    const result = await work(tx);
    await tx.done;
    return result;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // Already aborted by the failing request.
    }
    await tx.done.catch(() => undefined);
    throw error;
  }
}

const summary = ({ id, createdAt, reason, recordCount }: RestorePointSummary): RestorePointSummary => ({ id, createdAt, reason, recordCount });

/** Open (creating or migrating) the database `name`. Uses the global `indexedDB`. */
export async function openIndexedDbStore(name: string, options?: StoreOptions): Promise<LocalStore> {
  const localOnly = localOnlySet(options);
  const isLocal = (r: { readonly collection: string }): boolean => localOnly.has(r.collection);
  const db = await openDB<SinewDb>(name, 1, {
    upgrade(upgrading, oldVersion) {
      // One block per version, so a database from any older release is migrated in order.
      if (oldVersion < 1) {
        const records = upgrading.createObjectStore("records", { keyPath: ["collection", "id"] });
        records.createIndex("byCollection", "collection");
        records.createIndex("byHlc", "hlc");
        upgrading.createObjectStore("outbox", { keyPath: ["collection", "id"] }).createIndex("byHlc", "hlc");
        upgrading.createObjectStore("meta", { keyPath: "key" });
        upgrading.createObjectStore("quarantine", { keyPath: "id" });
        upgrading.createObjectStore("restorePoints", { keyPath: "id" });
        upgrading.createObjectStore("secrets", { keyPath: "name" });
      }
    },
  });

  return {
    localOnly,

    write: (input) =>
      inTransaction(db, ["records", "outbox"], async (tx) => {
        const archive = tx.objectStore("records");
        const pending = tx.objectStore("outbox");
        const outcomes: WriteOutcome[] = [];
        for (const record of input) {
          const current = await archive.get(keyOf(record));
          if (current !== undefined && compareHlc(record.hlc, current.hlc) <= 0) {
            outcomes.push("stale");
            continue;
          }
          if (isLocal(record)) {
            if (record.deleted) await archive.delete(keyOf(record));
            else await archive.put(record);
          } else {
            await archive.put(record);
            await pending.put(record);
          }
          outcomes.push("written");
        }
        return outcomes;
      }),

    get: (key) => db.get("records", keyOf(key)),

    async list(collection, options) {
      const rows = await db.getAllFromIndex("records", "byCollection", collection);
      return options?.includeDeleted === true ? rows : rows.filter((r) => !r.deleted);
    },

    async allRecords() {
      const rows = await db.getAll("records");
      return localOnly.size === 0 ? rows : rows.filter((r) => !isLocal(r));
    },

    async maxHlc() {
      const cursor = await db.transaction("records").store.index("byHlc").openCursor(null, "prev");
      return cursor?.value.hlc ?? null;
    },

    // A collection declared local-only after it was synced may still have entries from before: they are never sent.
    async outbox() {
      const rows = await db.getAllFromIndex("outbox", "byHlc");
      return localOnly.size === 0 ? rows : rows.filter((r) => !isLocal(r));
    },

    markAcknowledged: (key, hlc) =>
      inTransaction(db, ["outbox"], async (tx) => {
        const outbox = tx.objectStore("outbox");
        const pending = await outbox.get(keyOf(key));
        if (pending === undefined || pending.hlc !== hlc) return false;
        await outbox.delete(keyOf(key));
        return true;
      }),

    restamp: (changes) =>
      inTransaction(db, ["records", "outbox"], async (tx) => {
        const archive = tx.objectStore("records");
        const pending = tx.objectStore("outbox");
        const done: Restamp[] = [];
        for (const change of changes) {
          const key = keyOf(change);
          const queued = await pending.get(key);
          if (queued === undefined || queued.hlc !== change.from) continue;
          const moved: StoredRecord = { ...queued, hlc: change.to };
          await pending.put(moved);
          const stored = await archive.get(key);
          if (stored === undefined || stored.hlc === change.from || compareHlc(change.to, stored.hlc) > 0) await archive.put(moved);
          done.push(change);
        }
        return done;
      }),

    cursor: () => cursorOf(db.transaction("meta").store),

    applyRemote: (rows, nextCursor) =>
      inTransaction(db, ["records", "meta"], async (tx) => {
        const archive = tx.objectStore("records");
        let applied = 0;
        for (const row of rows) {
          if (isLocal(row)) continue;
          const current = await archive.get(keyOf(row));
          if (current === undefined || compareHlc(row.hlc, current.hlc) > 0) {
            await archive.put(row);
            applied += 1;
          }
        }
        if (nextCursor !== undefined) {
          const meta = tx.objectStore("meta");
          if (nextCursor > (await cursorOf(meta))) await meta.put({ key: CURSOR_KEY, value: nextCursor });
        }
        return { applied, ignored: rows.length - applied };
      }),

    quarantine: (entries) =>
      inTransaction(db, ["quarantine"], async (tx) => {
        for (const entry of entries) await tx.objectStore("quarantine").put(entry);
      }),
    async listQuarantine() {
      const entries = await db.getAll("quarantine");
      return entries.sort((a, b) => a.quarantinedAt - b.quarantinedAt || (a.id < b.id ? -1 : 1));
    },
    removeQuarantine: (id) => db.delete("quarantine", id),

    replaceAll: (next: Snapshot, point: NewRestorePoint) =>
      inTransaction(db, ["records", "outbox", "meta", "restorePoints"], async (tx) => {
        const archive = tx.objectStore("records");
        const pending = tx.objectStore("outbox");
        // The current state is read and stored first, inside the same transaction as the overwrite.
        const all = await archive.getAll();
        const before: Snapshot = { records: localOnly.size === 0 ? all : all.filter((r) => !isLocal(r)), outbox: (await pending.index("byHlc").getAll()).filter((r) => !isLocal(r)), cursor: await cursorOf(tx.objectStore("meta")) };
        const saved: RestorePoint = { ...point, recordCount: before.records.length, snapshot: before };
        await tx.objectStore("restorePoints").put(saved);
        if (localOnly.size === 0) await archive.clear();
        else for (const row of all) if (!isLocal(row)) await archive.delete(keyOf(row));
        await pending.clear();
        for (const record of next.records) if (!isLocal(record)) await archive.put(record);
        for (const record of next.outbox) if (!isLocal(record)) await pending.put(record);
        await tx.objectStore("meta").put({ key: CURSOR_KEY, value: next.cursor });
        return summary(saved);
      }),
    async listRestorePoints() {
      const points = await db.getAll("restorePoints");
      return points.map(summary).sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
    },
    getRestorePoint: (id) => db.get("restorePoints", id),
    deleteRestorePoint: (id) => db.delete("restorePoints", id),

    async secrets() {
      const rows = await db.getAll("secrets");
      return Object.fromEntries(rows.map((row) => [row.name, row.value]));
    },
    async setSecret(name, value) {
      await db.put("secrets", { name, value });
    },
    deleteSecret: (name) => db.delete("secrets", name),
  };
}
