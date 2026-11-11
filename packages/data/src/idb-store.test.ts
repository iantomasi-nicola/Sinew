import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { openDB } from "idb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportBackup, restoreBackup, undoRestore } from "./backup";
import { putRecord, removeRecord } from "./context";
import { openIndexedDbStore } from "./idb-store";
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

describe("IndexedDB store: atomic transactions", () => {
  it("leaves the archive unchanged when the outbox write fails", async () => {
    const store = await open();
    const before = record(1, 100);
    await store.write([before]);

    failPutsInto("outbox");
    await expect(store.write([record(1, 200, { data: { kg: 1 } }), record(2, 200)])).rejects.toThrow("QuotaExceededError");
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
    await expect(store.applyRemote([record(1, 100)], 8)).rejects.toThrow("QuotaExceededError");
    vi.restoreAllMocks();

    expect(await store.allRecords()).toEqual([]);
    expect(await store.cursor()).toBe(2);
  });

  it("neither overwrites nor creates a restore point when the overwrite fails halfway", async () => {
    const store = await open();
    const before = record(1, 100);
    await store.write([before]);

    failPutsInto("meta");
    await expect(store.replaceAll({ records: [record(2, 500)], outbox: [], cursor: 3 }, { id: uuid(60), createdAt: 1, reason: "restore" })).rejects.toThrow("QuotaExceededError");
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
