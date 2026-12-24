import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { openDB } from "idb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportBackup, restoreBackup, undoRestore } from "./backup";
import { putRecord, removeRecord } from "./context";
import { openIndexedDbStore, StorageFullError, StoreOpenError, V1_SCHEMA, type StoreSchema } from "./idb-store";
import { makeContext, record, uuid } from "./test-support/fixtures";
import type { StoreOptions } from "./store";
import { runStoreContract } from "./test-support/store-contract";

let databases = 0;
/** A database name nobody used before: every store a test opens starts empty. */
const open = (options?: StoreOptions) => openIndexedDbStore(`sinew-test-${databases++}`, options);

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => {
  vi.restoreAllMocks();
});

runStoreContract("IndexedDB", open, 20);

/** Make every `put` into the named object store fail the way a full disk or a quota error would. */
function failPutsInto(storeName: string): void {
  const original = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...args: Parameters<typeof original>) {
    if (this.name === storeName) throw new Error("QuotaExceededError (simulated)");
    return original.apply(this, args);
  });
}

describe("IndexedDB store: durability", () => {
  it("keeps everything after the database is closed and opened again", async () => {
    const first = await openIndexedDbStore("sinew-reopen");
    await first.write([record(1, 100)]);
    await first.applyRemote([record(2, 200)], 9);
    await first.setSecret("intervals", "synthetic-key");
    await first.quarantine([{ id: uuid(7), source: "remote", code: "invalid-record", reason: "x", payload: null, quarantinedAt: 1 }]);

    const second = await openIndexedDbStore("sinew-reopen");
    expect((await second.allRecords()).map((r) => r.id)).toEqual([uuid(1), uuid(2)]);
    expect((await second.outbox()).map((r) => r.id)).toEqual([uuid(1)]);
    expect(await second.cursor()).toBe(9);
    expect(await second.secrets()).toEqual({ intervals: "synthetic-key" });
    expect(await second.listQuarantine()).toHaveLength(1);
  });
});

describe("IndexedDB store: a database written by an earlier build", () => {
  // The layout of version 1, frozen here on purpose: renaming a store, a key path or an index without a new `upgrade`
  // block would make a person's existing database stop opening after an app update. This must keep passing.
  it("opens and reads a version-1 database created outside the store, with every table intact", async () => {
    const legacy = await openDB("sinew-v1-frozen", 1, {
      upgrade(db) {
        const records = db.createObjectStore("records", { keyPath: ["collection", "id"] });
        records.createIndex("byCollection", "collection");
        records.createIndex("byHlc", "hlc");
        db.createObjectStore("outbox", { keyPath: ["collection", "id"] }).createIndex("byHlc", "hlc");
        db.createObjectStore("meta", { keyPath: "key" });
        db.createObjectStore("quarantine", { keyPath: "id" });
        db.createObjectStore("restorePoints", { keyPath: "id" });
        db.createObjectStore("secrets", { keyPath: "name" });
      },
    });
    const row = record(1, 100);
    await legacy.put("records", row);
    await legacy.put("outbox", row);
    await legacy.put("meta", { key: "cursor", value: 12 });
    await legacy.put("secrets", { name: "intervals", value: "synthetic-key" });
    legacy.close();

    const store = await openIndexedDbStore("sinew-v1-frozen");
    expect(await store.allRecords()).toEqual([row]);
    expect(await store.outbox()).toEqual([row]);
    expect(await store.list("weights")).toEqual([row]);
    expect(await store.cursor()).toBe(12);
    expect(await store.secrets()).toEqual({ intervals: "synthetic-key" });
    expect(await store.write([record(2, 200)])).toEqual(["written"]);
    expect((await store.allRecords()).map((r) => r.id)).toEqual([uuid(1), uuid(2)]);
  });
});

/** The version-1 layout, built outside the store on purpose: the frozen picture of what an earlier build left on disk. */
async function frozenV1(name: string, version = 1): Promise<void> {
  const legacy = await openDB(name, version, {
    upgrade(db) {
      const records = db.createObjectStore("records", { keyPath: ["collection", "id"] });
      records.createIndex("byCollection", "collection");
      records.createIndex("byHlc", "hlc");
      db.createObjectStore("outbox", { keyPath: ["collection", "id"] }).createIndex("byHlc", "hlc");
      db.createObjectStore("meta", { keyPath: "key" });
      db.createObjectStore("quarantine", { keyPath: "id" });
      db.createObjectStore("restorePoints", { keyPath: "id" });
      db.createObjectStore("secrets", { keyPath: "name" });
    },
  });
  await legacy.put("records", record(1, 100));
  await legacy.put("outbox", record(1, 100));
  legacy.close();
}

/** A hypothetical next release: version 2 adds one table and stamps every record with a marker. */
const V2_SCHEMA: StoreSchema = {
  version: 2,
  steps: [
    ...V1_SCHEMA.steps,
    async (db, tx, oldVersion) => {
      if (oldVersion >= 2) return;
      (db as unknown as IDBDatabase).createObjectStore("extra", { keyPath: "key" });
      const records = tx.objectStore("records");
      for (let cursor = await records.openCursor(); cursor !== null; cursor = await cursor.continue()) {
        await cursor.update({ ...cursor.value, data: { ...(cursor.value.data as object), migrated: true } });
      }
    },
  ],
};

describe("IndexedDB store: a database newer than the code (a build rolled back)", () => {
  it("refuses to open it, says why, and leaves every byte on disk untouched", async () => {
    await frozenV1("sinew-newer", 3);
    const error = await openIndexedDbStore("sinew-newer").catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(StoreOpenError);
    expect(error).toMatchObject({ code: "newer-than-code", codeVersion: 1 });
    const disk = await openDB("sinew-newer", 3);
    expect(await disk.getAll("records")).toEqual([record(1, 100)]);
    expect(await disk.getAll("outbox")).toEqual([record(1, 100)]);
    disk.close();
  });

  it("is what a rollback after the v1 to v2 migration looks like, and the migrated data survives it", async () => {
    await frozenV1("sinew-rollback");
    (await openIndexedDbStore("sinew-rollback", undefined, undefined, V2_SCHEMA)).close();
    await expect(openIndexedDbStore("sinew-rollback")).rejects.toMatchObject({ code: "newer-than-code" });
    const again = await openIndexedDbStore("sinew-rollback", undefined, undefined, V2_SCHEMA);
    expect((await again.allRecords()).map((r) => r.data)).toEqual([{ kg: 71, migrated: true }]);
  });
});

describe("IndexedDB store: the migration from version 1 to version 2", () => {
  it("upgrades a frozen v1 database in place, keeping every row and running the new step once", async () => {
    await frozenV1("sinew-migrate");
    const store = await openIndexedDbStore("sinew-migrate", undefined, undefined, V2_SCHEMA);
    expect((await store.allRecords()).map((r) => r.data)).toEqual([{ kg: 71, migrated: true }]);
    expect((await store.outbox()).map((r) => r.id)).toEqual([uuid(1)]);
    store.close();
    const disk = await openDB("sinew-migrate");
    expect(disk.version).toBe(2);
    expect([...disk.objectStoreNames]).toContain("extra");
    disk.close();
    const reopened = await openIndexedDbStore("sinew-migrate", undefined, undefined, V2_SCHEMA);
    expect((await reopened.allRecords()).map((r) => r.data)).toEqual([{ kg: 71, migrated: true }]);
  });

  it("a fresh install gets the same layout as an upgraded one", async () => {
    (await openIndexedDbStore("sinew-fresh-v2", undefined, undefined, V2_SCHEMA)).close();
    const disk = await openDB("sinew-fresh-v2");
    expect([...disk.objectStoreNames].sort()).toEqual(["extra", "meta", "outbox", "quarantine", "records", "restorePoints", "secrets"]);
    disk.close();
  });

  it("a step that throws aborts the whole upgrade: the database stays at version 1, intact", async () => {
    await frozenV1("sinew-failed-step");
    const broken: StoreSchema = { version: 2, steps: [...V1_SCHEMA.steps, () => Promise.reject(new Error("boom"))] };
    await expect(openIndexedDbStore("sinew-failed-step", undefined, undefined, broken)).rejects.toBeDefined();
    const disk = await openDB("sinew-failed-step");
    expect(disk.version).toBe(1);
    expect(await disk.getAll("records")).toEqual([record(1, 100)]);
    disk.close();
  });
});

describe("IndexedDB store: another tab changes the schema", () => {
  it("steps aside when a newer version is requested: closes its connection, tells the app, and does not block the upgrade", async () => {
    const closed = vi.fn();
    const store = await openIndexedDbStore("sinew-blocking", undefined, { onClosed: closed });
    await store.write([record(1, 100)]);
    const upgraded = await openDB("sinew-blocking", 2, { upgrade: (db) => void db.createObjectStore("extra", { keyPath: "key" }) });
    expect(closed).toHaveBeenCalledWith("superseded");
    expect(await upgraded.getAll("records")).toEqual([record(1, 100)]);
    upgraded.close();
    await expect(store.write([record(2, 200)])).rejects.toBeDefined();
  });

  it("when an old connection will not let go, gives up with a clear error after a grace period, and the late connection is closed", async () => {
    const stubborn = await openDB("sinew-blocked", 1, { upgrade: () => undefined });
    const blocked = vi.fn();
    await expect(openIndexedDbStore("sinew-blocked", undefined, { onBlocked: blocked, blockedGraceMs: 20 }, V2_SCHEMA)).rejects.toMatchObject({ code: "blocked" });
    expect(blocked).toHaveBeenCalledTimes(1);
    stubborn.close();
    // The abandoned request completes now; if its connection stayed open, this next upgrade would be blocked forever.
    const next = await openDB("sinew-blocked", 3, { blocked: () => expect.unreachable("a connection leaked") });
    next.close();
  });

  it("does not give up when the other tab lets go within the grace period", async () => {
    await frozenV1("sinew-quick");
    const stubborn = await openDB("sinew-quick", 1);
    const opening = openIndexedDbStore("sinew-quick", undefined, { blockedGraceMs: 5_000 }, V2_SCHEMA);
    setTimeout(() => stubborn.close(), 20);
    const store = await opening;
    expect((await store.allRecords()).map((r) => r.id)).toEqual([uuid(1)]);
  });
});

describe("IndexedDB store: atomic transactions", () => {
  it("leaves the archive unchanged when the outbox write fails", async () => {
    const store = await open();
    const before = record(1, 100);
    await store.write([before]);

    failPutsInto("outbox");
    await expect(store.write([record(1, 200, { data: { kg: 1 } }), record(2, 200)])).rejects.toThrow(StorageFullError);
    vi.restoreAllMocks();

    expect(await store.allRecords()).toEqual([before]);
    expect(await store.outbox()).toEqual([before]);
    // And the store is still usable: the failed transaction did not wedge it.
    expect(await store.write([record(1, 300)])).toEqual(["written"]);
  });

  it("applies no row and moves no cursor when the cursor write fails", async () => {
    const store = await open();
    await store.applyRemote([], 2);

    failPutsInto("meta");
    await expect(store.applyRemote([record(1, 100)], 8)).rejects.toThrow(StorageFullError);
    vi.restoreAllMocks();

    expect(await store.allRecords()).toEqual([]);
    expect(await store.cursor()).toBe(2);
  });

  it("neither overwrites nor creates a restore point when the overwrite fails halfway", async () => {
    const store = await open();
    const before = record(1, 100);
    await store.write([before]);

    failPutsInto("meta");
    await expect(store.replaceAll({ records: [record(2, 500)], outbox: [], cursor: 3 }, { id: uuid(60), createdAt: 1, reason: "restore" })).rejects.toThrow(StorageFullError);
    vi.restoreAllMocks();

    expect(await store.allRecords()).toEqual([before]);
    expect(await store.outbox()).toEqual([before]);
    expect(await store.listRestorePoints()).toEqual([]);
  });
});

describe("IndexedDB store: backup and restore end to end", () => {
  it("round-trips a backup into a fresh database and undoes a restore", async () => {
    const source = makeContext(await open());
    await putRecord(source, { collection: "weights", id: uuid(1) }, { kg: 70.5, note: null });
    await putRecord(source, { collection: "meals", id: uuid(2) }, { items: [{ g: 80 }] });
    await removeRecord(source, { collection: "meals", id: uuid(2) });
    const text = await exportBackup(source);

    const target = makeContext(await open());
    await putRecord(target, { collection: "weights", id: uuid(9) }, { kg: 1 });
    const before = await target.store.allRecords();
    const restored = await restoreBackup(target, text);
    expect(restored.ok).toBe(true);
    expect(await target.store.allRecords()).toEqual(await source.store.allRecords());
    expect(await exportBackup(target)).toBe(text);

    if (restored.ok) await undoRestore(target, restored.value.restorePoint.id);
    expect(await target.store.allRecords()).toEqual(before);
  });
});
