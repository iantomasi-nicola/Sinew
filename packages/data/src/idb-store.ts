import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction, type StoreNames } from "idb";
import { compareHlc } from "./hlc";
import type { StoredRecord } from "./record";
import { localOnlySet, type LocalStore, type NewRestorePoint, type QuarantineEntry, type Restamp, type RestorePoint, type RestorePointSummary, type Snapshot, type StoreOptions, type WriteOutcome } from "./store";

/**
 * The only file that touches IndexedDB. Layout (version 1, see `V1_SCHEMA`):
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

/** The device has no space left: the write was refused whole (nothing half saved) and works again once space is freed. */
export class StorageFullError extends Error {
  constructor(cause: unknown) {
    super("Lo spazio del dispositivo è esaurito: la modifica non è stata salvata. Libera spazio o esporta un backup e riprova. / The device is out of space: the change was not saved.", { cause });
    this.name = "StorageFullError";
  }
}

const isQuota = (error: unknown): boolean => error instanceof Error && (error.name === "QuotaExceededError" || /QuotaExceededError/.test(error.message));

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
    throw isQuota(error) ? new StorageFullError(error) : error;
  }
}

const summary = ({ id, createdAt, reason, recordCount }: RestorePointSummary): RestorePointSummary => ({ id, createdAt, reason, recordCount });

/** The versionchange transaction in which a schema step runs: it covers every table, and nothing outside IndexedDB may be awaited in it. */
type UpgradeTx = IDBPTransaction<SinewDb, StoreNames<SinewDb>[], "versionchange">;

/** One migration step. It runs only for a database older than it; `oldVersion` is 0 for a fresh install. */
export type UpgradeStep = (db: IDBPDatabase<SinewDb>, tx: UpgradeTx, oldVersion: number) => void | Promise<void>;

/** The on-disk layout: a version number and the ordered steps that build it from nothing or from any earlier version. */
export interface StoreSchema {
  readonly version: number;
  readonly steps: readonly UpgradeStep[];
}

/** Version 1. A step never edits a past block: a new layout is a new version with its own block (see the frozen tests). */
export const V1_SCHEMA: StoreSchema = {
  version: 1,
  steps: [
    (upgrading, _tx, oldVersion) => {
      if (oldVersion >= 1) return;
      const records = upgrading.createObjectStore("records", { keyPath: ["collection", "id"] });
      records.createIndex("byCollection", "collection");
      records.createIndex("byHlc", "hlc");
      upgrading.createObjectStore("outbox", { keyPath: ["collection", "id"] }).createIndex("byHlc", "hlc");
      upgrading.createObjectStore("meta", { keyPath: "key" });
      upgrading.createObjectStore("quarantine", { keyPath: "id" });
      upgrading.createObjectStore("restorePoints", { keyPath: "id" });
      upgrading.createObjectStore("secrets", { keyPath: "name" });
    },
  ],
};

/** The layout this build writes. Raising it is a migration: add a step to this list and a frozen test of the old layout. */
export const CURRENT_SCHEMA: StoreSchema = V1_SCHEMA;

export type StoreOpenErrorCode = "newer-than-code" | "blocked";

/**
 * The store could not be opened without risking the data. `newer-than-code`: the database on disk was written by a
 * newer build than this code (a rollback), so nothing is read or written until the app is updated. `blocked`: another
 * tab still holds an older connection that prevents the upgrade.
 */
export class StoreOpenError extends Error {
  readonly code: StoreOpenErrorCode;
  readonly codeVersion: number;
  constructor(code: StoreOpenErrorCode, codeVersion: number) {
    super(code === "newer-than-code" ? "The local database was written by a newer version of the app" : "Another tab keeps an older version of the database open");
    this.name = "StoreOpenError";
    this.code = code;
    this.codeVersion = codeVersion;
  }
}

/** Why a connection that was open is closed now: `superseded` by another tab's upgrade, or `terminated` by the browser. */
export type ClosedReason = "superseded" | "terminated";

export interface OpenHooks {
  /** An older connection (another tab) delays the upgrade. */
  readonly onBlocked?: () => void;
  /** The connection was closed after opening; every later call on the store fails, so the app must reload. */
  readonly onClosed?: (reason: ClosedReason) => void;
  /** How long to wait for the other tab before giving up with `blocked` (default 4 s). */
  readonly blockedGraceMs?: number;
}

/** A store backed by IndexedDB, which can also be closed (the memory store has nothing to close). */
export type IndexedDbStore = LocalStore & { close(): void };

const DEFAULT_BLOCKED_GRACE_MS = 4_000;

/** Open the database and run the schema steps; a step that fails aborts the upgrade, so the database stays at its old version. */
async function openDatabase(name: string, schema: StoreSchema, hooks: OpenHooks): Promise<Db> {
  let stepFailure: unknown;
  let abandoned = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let giveUp: (error: StoreOpenError) => void = () => undefined;
  const gaveUp = new Promise<never>((_, reject) => {
    giveUp = reject;
  });
  let current: Db | undefined;
  const opening = openDB<SinewDb>(name, schema.version, {
    upgrade(upgrading, oldVersion, _newVersion, tx) {
      // An aborted upgrade rejects `tx.done`; the open request reports it, so this one is not an extra unhandled error.
      tx.done.catch(() => undefined);
      if (abandoned) {
        tx.abort();
        return;
      }
      // The browser does not wait for what `upgrade` returns: run the steps in order and abort the upgrade on the first failure.
      void (async () => {
        for (const step of schema.steps) await step(upgrading, tx, oldVersion);
      })().catch((error: unknown) => {
        stepFailure = error;
        try {
          tx.abort();
        } catch {
          // Already finished or aborted.
        }
      });
    },
    blocked() {
      hooks.onBlocked?.();
      timer ??= setTimeout(() => {
        abandoned = true;
        giveUp(new StoreOpenError("blocked", schema.version));
      }, hooks.blockedGraceMs ?? DEFAULT_BLOCKED_GRACE_MS);
    },
    blocking() {
      // Another tab asks for a newer version: let go at once, or its upgrade (and the update of the app) waits for this tab.
      hooks.onClosed?.("superseded");
      current?.close();
    },
    terminated() {
      hooks.onClosed?.("terminated");
    },
  });
  try {
    current = await Promise.race([opening, gaveUp]);
    return current;
  } catch (error) {
    if (abandoned) {
      // The request is still pending: when it completes, its connection must not stay open.
      void opening.then((late) => late.close(), () => undefined);
      throw error;
    }
    if (stepFailure !== undefined) throw stepFailure;
    if (error instanceof DOMException && error.name === "VersionError") throw new StoreOpenError("newer-than-code", schema.version);
    throw error;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Open (creating or migrating) the database `name`. Uses the global `indexedDB`. `schema` is `CURRENT_SCHEMA` except in
 * tests of a migration. Rejects with `StoreOpenError` when opening would put the data at risk; any other failure is the
 * browser's own (private mode, no storage).
 */
export async function openIndexedDbStore(name: string, options?: StoreOptions, hooks: OpenHooks = {}, schema: StoreSchema = CURRENT_SCHEMA): Promise<IndexedDbStore> {
  const localOnly = localOnlySet(options);
  const isLocal = (r: { readonly collection: string }): boolean => localOnly.has(r.collection);
  const db = await openDatabase(name, schema, hooks);

  return {
    localOnly,
    close: () => db.close(),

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
    eraseAll: () =>
      inTransaction(db, ["records", "outbox", "meta", "quarantine", "restorePoints", "secrets"], async (tx) => {
        await Promise.all([...tx.objectStoreNames].map((name) => tx.objectStore(name).clear()));
      }),
  };
}
