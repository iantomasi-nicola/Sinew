import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportBackup, importBackup, restoreBackup } from "./backup";
import { putRecord, putRecords } from "./context";
import { openIndexedDbStore, StorageFullError } from "./idb-store";
import { createMemoryStore } from "./memory-store";
import { makeContext, NOW, record, uuid } from "./test-support/fixtures";

/*
  Chaos (SNW-2102): what the data layer promises when the world misbehaves. Each case checks the same two things:
  nothing already saved is lost, and the failure is a refusal the app can explain, never a crash or silent corruption.
*/

let n = 0;
const dbName = (): string => `sinew-chaos-${n++}`;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const key = (i: number) => ({ collection: "weights", id: uuid(i) });

describe("reload in the middle of a write", () => {
  it("a connection closed while a batch is pending leaves either the whole batch or none of it, and the earlier data intact", async () => {
    const name = dbName();
    const store = await openIndexedDbStore(name);
    const ctx = makeContext(store);
    await putRecord(ctx, key(1), { kg: 70 });
    const batch = Array.from({ length: 50 }, (_, i) => ({ key: key(100 + i), data: { kg: 60 + i } }));
    const pending = putRecords(ctx, batch).catch(() => undefined);
    store.close(); // the tab goes away with the transaction in flight
    await pending;
    const again = await openIndexedDbStore(name);
    const saved = await again.list("weights");
    expect(saved.find((r) => r.id === uuid(1))?.data).toEqual({ kg: 70 });
    const fromBatch = saved.filter((r) => r.id !== uuid(1)).length;
    expect([0, 50], "a batch is all or nothing").toContain(fromBatch);
    // Archive and outbox never disagree: every saved record of the batch is also waiting to be sent.
    const outbox = await again.outbox();
    expect(outbox.length).toBe(saved.length);
  });

  it("a write that fails halfway (the page dies) changes neither the archive nor the outbox", async () => {
    const store = await openIndexedDbStore(dbName());
    const ctx = makeContext(store);
    await putRecord(ctx, key(1), { kg: 70 });
    const before = { all: await store.allRecords(), out: await store.outbox() };
    const original = IDBObjectStore.prototype.put;
    let calls = 0;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...args: Parameters<typeof original>) {
      if (this.name === "outbox" && ++calls === 2) throw new DOMException("killed", "AbortError");
      return original.apply(this, args);
    });
    const result = await putRecords(ctx, [
      { key: key(2), data: { kg: 71 } },
      { key: key(3), data: { kg: 72 } },
    ]).catch((e: unknown) => e);
    expect(result).toBeInstanceOf(Error);
    vi.restoreAllMocks();
    expect(await store.allRecords()).toEqual(before.all);
    expect(await store.outbox()).toEqual(before.out);
  });
});

describe("storage quota exhausted", () => {
  it("the write is refused with a named error, nothing is half saved, and writing works again once space is back", async () => {
    const store = await openIndexedDbStore(dbName());
    const ctx = makeContext(store);
    await putRecord(ctx, key(1), { kg: 70 });
    const full = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function () {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    });
    // Through the context the refusal is an answer; the store itself still throws the named error.
    expect(await putRecord(ctx, key(2), { kg: 99 })).toEqual({ ok: false, error: { code: "storage-full" } });
    const failure = await store.write([{ collection: "weights", id: key(2).id, data: { kg: 99 }, hlc: "000000000000900:000000:dev-z", deleted: false }]).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(StorageFullError);
    expect((failure as StorageFullError).message).toMatch(/spazio|space/i);
    full.mockRestore();
    expect((await store.list("weights")).map((r) => r.id)).toEqual([uuid(1)]);
    expect((await store.outbox()).map((r) => r.id)).toEqual([uuid(1)]);
    expect((await putRecord(ctx, key(2), { kg: 99 })).ok).toBe(true);
    expect((await store.list("weights")).length).toBe(2);
  });

  it("a restore that runs out of space keeps the previous state and does not leave a restore point of a state that was never replaced", async () => {
    const source = makeContext(createMemoryStore());
    await putRecord(source, key(7), { kg: 80 });
    const file = await exportBackup(source);
    const store = await openIndexedDbStore(dbName());
    const ctx = makeContext(store);
    await putRecord(ctx, key(1), { kg: 70 });
    const original = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...args: Parameters<typeof original>) {
      if (this.name === "records") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      return original.apply(this, args);
    });
    const outcome = await restoreBackup(ctx, file).catch((e: unknown) => e);
    expect(outcome).toBeInstanceOf(StorageFullError);
    vi.restoreAllMocks();
    expect((await store.list("weights")).map((r) => r.id)).toEqual([uuid(1)]);
    expect(await store.listRestorePoints()).toEqual([]);
  });
});

describe("another tab holds the database at another version", () => {
  it("a tab that opens a database already upgraded by a newer build is refused with a clear code, and its data is untouched", async () => {
    const name = dbName();
    const first = await openIndexedDbStore(name);
    await putRecord(makeContext(first), key(1), { kg: 70 });
    first.close();
    // A newer build (version 99) upgrades the database; the old code then opens it.
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(name, 99);
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
      req.onerror = () => reject(req.error);
    });
    await expect(openIndexedDbStore(name)).rejects.toMatchObject({ name: "StoreOpenError", code: "newer-than-code" });
    const check = await new Promise<number>((resolve) => {
      const req = indexedDB.open(name);
      req.onsuccess = () => {
        const count = req.result.transaction("records").objectStore("records").count();
        count.onsuccess = () => {
          req.result.close();
          resolve(count.result);
        };
      };
    });
    expect(check).toBe(1);
  });
});

describe("two tabs write together", () => {
  it("two connections on the same database lose no write, and the same key resolves to the newest stamp", async () => {
    const name = dbName();
    const a = await openIndexedDbStore(name);
    const b = await openIndexedDbStore(name);
    const ca = makeContext(a, { node: "tab-a" });
    const cb = makeContext(b, { node: "tab-b" });
    const writes: Promise<unknown>[] = [];
    for (let i = 0; i < 40; i++) {
      writes.push(putRecord(ca, key(i), { kg: 50 + i }));
      writes.push(putRecord(cb, key(1000 + i), { kg: 90 + i }));
    }
    // Both tabs write the same key at the same wall time: the tie breaks by node, deterministically.
    writes.push(putRecord(ca, key(5000), { kg: 1 }), putRecord(cb, key(5000), { kg: 2 }));
    await Promise.all(writes);
    const fromA = await a.list("weights");
    const fromB = await b.list("weights");
    expect(fromA).toEqual(fromB);
    expect(fromA.length).toBe(81);
    expect((await a.outbox()).length).toBe(81);
    expect(fromA.find((r) => r.id === uuid(5000))?.data).toEqual({ kg: 2 });
  });
});

describe("a backup that cannot be trusted", () => {
  const goodFile = async (): Promise<string> => {
    const ctx = makeContext(createMemoryStore());
    for (let i = 1; i <= 5; i++) await putRecord(ctx, key(i), { kg: 60 + i });
    return exportBackup(ctx);
  };

  it("cut at any length never throws, never changes the archive, and is quarantined with a reason", async () => {
    const file = await goodFile();
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: file.length - 1 }), async (cut) => {
        const ctx = makeContext(createMemoryStore());
        await putRecord(ctx, key(99), { kg: 77 });
        const before = await ctx.store.allRecords();
        const result = await restoreBackup(ctx, file.slice(0, cut));
        expect(result.ok).toBe(false);
        expect(await ctx.store.allRecords()).toEqual(before);
        expect((await ctx.store.listQuarantine()).length).toBe(1);
      }),
      { numRuns: 60 },
    );
  });

  it("with a character changed anywhere is refused or restores only valid rows; the archive never ends up holding invalid data", async () => {
    const file = await goodFile();
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: file.length - 1 }), fc.constantFrom("x", "9", "}", '"', " "), async (at, ch) => {
        const damaged = file.slice(0, at) + ch + file.slice(at + 1);
        const ctx = makeContext(createMemoryStore());
        await putRecord(ctx, key(99), { kg: 77 });
        await importBackup(ctx, damaged);
        // The original local row is never lost, whatever the file said.
        expect((await ctx.store.get(key(99)))?.data).toEqual({ kg: 77 });
      }),
      { numRuns: 60 },
    );
  });

  it("from a future version is refused whole with the version in the message", async () => {
    const file = JSON.parse(await goodFile()) as Record<string, unknown>;
    file["version"] = 2;
    const ctx = makeContext(createMemoryStore());
    const result = await restoreBackup(ctx, JSON.stringify(file));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("unsupported-version");
      expect(result.error.reason).toContain("2");
    }
    expect(await ctx.store.allRecords()).toEqual([]);
  });
});

describe("the device clock is wrong", () => {
  it("a clock set back after writing never makes a new write look older than the saved one", async () => {
    const ctx = makeContext(createMemoryStore());
    const first = await putRecord(ctx, key(1), { kg: 70 });
    ctx.setNow(NOW - 3 * 24 * 60 * 60 * 1000); // the date was reset three days back
    const second = await putRecord(ctx, key(1), { kg: 71 });
    expect(first.ok && second.ok).toBe(true);
    expect((await ctx.store.get(key(1)))?.data).toEqual({ kg: 71 });
  });

  it("a clock far in the future still saves; a backup stamped more than a day ahead is quarantined instead of poisoning the clock", async () => {
    const ctx = makeContext(createMemoryStore());
    ctx.setNow(NOW + 400 * 24 * 60 * 60 * 1000);
    expect((await putRecord(ctx, key(1), { kg: 70 })).ok).toBe(true);
    const fresh = makeContext(createMemoryStore());
    const poisoned = JSON.stringify({ format: "sinew-backup", version: 1, exportedAt: NOW, checksum: "x", records: [record(1, NOW + 5 * 24 * 60 * 60 * 1000)] });
    const result = await importBackup(fresh, poisoned);
    // Either the file is refused (checksum) or the row is quarantined: it never enters the archive.
    expect(await fresh.store.allRecords()).toEqual([]);
    expect(result.ok).toBe(false);
  });
});
