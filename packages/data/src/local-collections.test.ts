import "fake-indexeddb/auto";
import fc from "fast-check";
import { IDBFactory } from "fake-indexeddb";
import { openDB } from "idb";
import { beforeEach, describe, expect, it } from "vitest";
import { exportBackup, importBackup, restoreBackup } from "./backup";
import { putRecord, putRecords, removeRecord } from "./context";
import { openIndexedDbStore } from "./idb-store";
import { ingestRemote, recoverQuarantined } from "./ingest";
import { APP_COLLECTION_SCHEMAS } from "./app-schemas";
import { LOCAL_ONLY_COLLECTIONS } from "./local-collections";
import { createMemoryStore } from "./memory-store";
import { cacheRecordId, OFF_CACHE_COLLECTION, offCacheToData } from "./off-records";
import type { StoredRecord } from "./record";
import type { LocalStore } from "./store";
import { makeContext, record, stamp, uuid } from "./test-support/fixtures";

const LOCAL = [...LOCAL_ONLY_COLLECTIONS, "ui_state"];
const UI = { collection: "ui_state", id: uuid(7) };
const entry = (key: string) => offCacheToData({ key, fetchedAt: 5, value: { kind: "not-found" } });
const CACHE = { collection: OFF_CACHE_COLLECTION, id: cacheRecordId("product:8000000000026") };

const memory = (): LocalStore => createMemoryStore({ localOnly: LOCAL });
const contextOn = (store: LocalStore) => makeContext(store, { schemas: APP_COLLECTION_SCHEMAS });

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe("registry", () => {
  it("declares off_cache as local and validates it with the app schemas, without making it a domain collection", async () => {
    expect([...LOCAL_ONLY_COLLECTIONS].sort()).toEqual(["assistant_exchanges", "legacy_undo", "off_cache", "record_history"]);
    const ctx = contextOn(memory());
    expect((await putRecord(ctx, CACHE, entry("product:8000000000026"))).ok).toBe(true);
    const bad = await putRecord(ctx, CACHE, { nonsense: true });
    expect(bad.ok).toBe(false);
    expect(await ctx.store.outbox()).toEqual([]);
  });
});

describe("putRecord / removeRecord on a local collection", () => {
  it("writes without touching the outbox and deletes the row for good", async () => {
    const ctx = contextOn(memory());
    await putRecord(ctx, UI, { tab: "week" });
    await putRecords(ctx, [{ key: { collection: "ui_state", id: uuid(8) }, data: { tab: "day" } }]);
    expect(await ctx.store.outbox()).toEqual([]);
    expect((await ctx.store.list("ui_state")).map((r) => r.id)).toEqual([uuid(7), uuid(8)]);

    const removed = await removeRecord(ctx, UI);
    expect(removed.ok && removed.value.deleted).toBe(true);
    expect(await ctx.store.get(UI)).toBeUndefined();
    expect(await ctx.store.list("ui_state", { includeDeleted: true })).toHaveLength(1);
    expect(await ctx.store.outbox()).toEqual([]);
    expect((await removeRecord(ctx, UI)).ok).toBe(false);
  });

  it("deletes a synced record with a tombstone as before", async () => {
    const ctx = contextOn(memory());
    await putRecord(ctx, { collection: "weights", id: uuid(1) }, { kg: 70 });
    await removeRecord(ctx, { collection: "weights", id: uuid(1) });
    expect((await ctx.store.get({ collection: "weights", id: uuid(1) }))?.deleted).toBe(true);
    expect(await ctx.store.outbox()).toHaveLength(1);
  });
});

describe("the server cannot write local data", () => {
  const forged = (n: number): StoredRecord => record(n, 900, { collection: "ui_state" });

  it("quarantines a remote row of a local collection with a reason, and applies the rest", async () => {
    const ctx = contextOn(memory());
    const result = await ingestRemote(ctx, [forged(1), record(2, 100)], 6);
    expect(result.ok && result.value).toEqual({ applied: 1, ignored: 0, quarantined: 1 });
    expect(await ctx.store.cursor()).toBe(6);
    expect(await ctx.store.list("ui_state")).toEqual([]);
    const [quarantined] = await ctx.store.listQuarantine();
    expect(quarantined).toMatchObject({ source: "remote", code: "invalid-record" });
    expect(quarantined?.reason).toContain("local-only");
    expect(quarantined?.payload).toEqual(forged(1));
  });

  it("does not overwrite a local row with a newer remote one", async () => {
    const ctx = contextOn(memory());
    await putRecord(ctx, UI, { tab: "week" });
    await ingestRemote(ctx, [{ ...UI, data: { tab: "evil" }, hlc: stamp(9_999_999_999_999), deleted: false }]);
    expect((await ctx.store.get(UI))?.data).toEqual({ tab: "week" });
  });

  it("does not let recovery push the quarantined row in", async () => {
    const ctx = contextOn(memory());
    await ingestRemote(ctx, [forged(1)]);
    const [quarantined] = await ctx.store.listQuarantine();
    const recovered = await recoverQuarantined(ctx, quarantined?.id ?? "");
    expect(recovered.ok).toBe(false);
    expect(!recovered.ok && recovered.error.code).toBe("not-recoverable");
    expect(await ctx.store.listQuarantine()).toHaveLength(1);
  });
});

describe("backup policy: local collections stay out unless asked for", () => {
  async function populated() {
    const ctx = contextOn(memory());
    await putRecord(ctx, { collection: "weights", id: uuid(1) }, { kg: 70 });
    await putRecord(ctx, CACHE, entry("product:8000000000026"));
    await putRecord(ctx, UI, { tab: "week" });
    return ctx;
  }
  const collectionsIn = (text: string): string[] => [...new Set((JSON.parse(text) as { records: StoredRecord[] }).records.map((r) => r.collection))];

  it("leaves them out of the export by default", async () => {
    expect(collectionsIn(await exportBackup(await populated()))).toEqual(["weights"]);
  });

  it("carries only the local collections named, and ignores a name that is not local", async () => {
    const ctx = await populated();
    expect(collectionsIn(await exportBackup(ctx, { includeLocal: ["ui_state"] }))).toEqual(["ui_state", "weights"]);
    expect(collectionsIn(await exportBackup(ctx, { includeLocal: ["weights", "nothing"] }))).toEqual(["weights"]);
  });

  it("restores the named ones on this device only, and counts those it skipped", async () => {
    const source = await populated();
    const text = await exportBackup(source, { includeLocal: ["ui_state", "off_cache"] });

    const plain = contextOn(memory());
    const skipped = await restoreBackup(plain, text);
    expect(skipped.ok && skipped.value).toMatchObject({ restored: 1, skippedLocal: 2 });
    expect(await plain.store.list("ui_state")).toEqual([]);

    const target = contextOn(memory());
    await putRecord(target, UI, { tab: "mine" });
    const restored = await restoreBackup(target, text, { includeLocal: ["ui_state"] });
    expect(restored.ok && restored.value).toMatchObject({ restored: 2, skippedLocal: 1 });
    // Same key on both sides: the stamp rule decides, as everywhere.
    expect(await target.store.list("ui_state")).toHaveLength(1);
    expect(await target.store.list(OFF_CACHE_COLLECTION)).toEqual([]);
    expect((await target.store.outbox()).every((r) => r.collection === "weights")).toBe(true);
  });

  it("merges the named ones through importBackup without sending them", async () => {
    const text = await exportBackup(await populated(), { includeLocal: ["ui_state"] });
    const target = contextOn(memory());
    const merged = await importBackup(target, text, { includeLocal: ["ui_state"] });
    expect(merged.ok && merged.value).toMatchObject({ written: 2, skippedLocal: 0 });
    expect(await target.store.list("ui_state")).toHaveLength(1);
    expect((await target.store.outbox()).map((r) => r.collection)).toEqual(["weights"]);
  });

  it("keeps the local rows of a device through a restore and does not put them in the restore point", async () => {
    const target = contextOn(memory());
    await putRecord(target, UI, { tab: "mine" });
    const restored = await restoreBackup(target, await exportBackup(await populated()));
    expect(restored.ok && restored.value.restorePoint.recordCount).toBe(0);
    expect((await target.store.get(UI))?.data).toEqual({ tab: "mine" });
  });

  it("property: any sequence of puts and removes on mixed collections leaves no local record in the outbox or the default backup", async () => {
    const step = fc.record({ remove: fc.boolean(), collection: fc.constantFrom("weights", "meals", "off_cache", "ui_state"), n: fc.integer({ min: 1, max: 4 }) });
    await fc.assert(
      fc.asyncProperty(fc.array(step, { maxLength: 30 }), async (steps) => {
        const ctx = makeContext(memory());
        for (const s of steps) {
          const key = { collection: s.collection, id: uuid(s.n) };
          if (s.remove) await removeRecord(ctx, key);
          else await putRecord(ctx, key, { n: s.n });
        }
        const isLocal = (r: { collection: string }): boolean => LOCAL.includes(r.collection);
        expect((await ctx.store.outbox()).some(isLocal)).toBe(false);
        const defaults = JSON.parse(await exportBackup(ctx)) as { records: StoredRecord[] };
        expect(defaults.records.some(isLocal)).toBe(false);
        // Asked for explicitly, the file holds exactly the live local rows and no tombstone.
        const all = JSON.parse(await exportBackup(ctx, { includeLocal: LOCAL })) as { records: StoredRecord[] };
        const local = all.records.filter(isLocal);
        expect(local.some((r) => r.deleted)).toBe(false);
        expect(local.length).toBe((await Promise.all(LOCAL.map((name) => ctx.store.list(name)))).flat().length);
      }),
      { numRuns: 100 },
    );
  });
});

describe("IndexedDB: declaring a local collection on an existing database", () => {
  const NAME = "sinew-from-v1";

  /** A version 1 database exactly as the previous release left it, written with the raw API. */
  async function seedVersion1(rows: readonly StoredRecord[], pending: readonly StoredRecord[]): Promise<void> {
    const db = await openDB(NAME, 1, {
      upgrade(upgrading) {
        const records = upgrading.createObjectStore("records", { keyPath: ["collection", "id"] });
        records.createIndex("byCollection", "collection");
        records.createIndex("byHlc", "hlc");
        upgrading.createObjectStore("outbox", { keyPath: ["collection", "id"] }).createIndex("byHlc", "hlc");
        upgrading.createObjectStore("meta", { keyPath: "key" });
        upgrading.createObjectStore("quarantine", { keyPath: "id" });
        upgrading.createObjectStore("restorePoints", { keyPath: "id" });
        upgrading.createObjectStore("secrets", { keyPath: "name" });
      },
    });
    for (const r of rows) await db.put("records", r);
    for (const r of pending) await db.put("outbox", r);
    await db.put("meta", { key: "cursor", value: 11 });
    await db.put("secrets", { name: "ai", value: "synthetic-key" });
    db.close();
  }

  it("needs no schema change: the version stays 1 and every existing row, the outbox, the cursor and the secrets are intact", async () => {
    const synced = record(1, 100);
    const oldCache = record(2, 110, { collection: OFF_CACHE_COLLECTION });
    await seedVersion1([synced, oldCache], [synced, oldCache]);

    const store = await openIndexedDbStore(NAME, { localOnly: LOCAL_ONLY_COLLECTIONS });
    expect(await store.allRecords()).toEqual([synced]);
    expect(await store.list(OFF_CACHE_COLLECTION)).toEqual([oldCache]);
    // A row that was queued before its collection became local is never sent.
    expect(await store.outbox()).toEqual([synced]);
    expect(await store.cursor()).toBe(11);
    expect(await store.secrets()).toEqual({ ai: "synthetic-key" });
    expect(await store.write([record(3, 200, { collection: OFF_CACHE_COLLECTION })])).toEqual(["written"]);
    expect(await store.outbox()).toEqual([synced]);

    const reopened = await openDB(NAME);
    expect(reopened.version).toBe(1);
    reopened.close();
  });

  it("opens the same database without the declaration and sees the old queue again", async () => {
    const oldCache = record(2, 110, { collection: OFF_CACHE_COLLECTION });
    await seedVersion1([oldCache], [oldCache]);
    expect(await (await openIndexedDbStore(NAME)).outbox()).toEqual([oldCache]);
  });
});
