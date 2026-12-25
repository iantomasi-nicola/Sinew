import { describe, expect, it } from "vitest";
import { z } from "zod";
import { putRecord, removeRecord } from "./context";
import { HISTORY_COLLECTION, listHistories, MAX_HISTORY_VERSIONS, readHistory, restoreVersion, withHistory } from "./history";
import { createMemoryStore } from "./memory-store";
import { makeContext, NOW, record, stamp, uuid } from "./test-support/fixtures";

const KEY = { collection: "weights", id: uuid(1) };

function setup(schemas?: Record<string, z.ZodType>) {
  const raw = createMemoryStore({ localOnly: [HISTORY_COLLECTION] });
  const ctx = makeContext(withHistory(raw, () => NOW), schemas === undefined ? {} : { schemas });
  return { raw, ctx };
}

describe("change history", () => {
  it("saves the version that a newer write replaces, newest first, and nothing for the first write", async () => {
    const { ctx } = setup();
    await putRecord(ctx, KEY, { kg: 70 });
    expect(await readHistory(ctx.store, KEY)).toBeUndefined();
    await putRecord(ctx, KEY, { kg: 71 });
    await putRecord(ctx, KEY, { kg: 72 });
    const history = await readHistory(ctx.store, KEY);
    expect(history?.versions.map((v) => v.data)).toEqual([{ kg: 71 }, { kg: 70 }]);
    expect(history?.current?.data).toEqual({ kg: 72 });
  });

  it("does not save a version when the content did not change, nor when the write is stale", async () => {
    const { ctx, raw } = setup();
    await putRecord(ctx, KEY, { kg: 70 });
    await putRecord(ctx, KEY, { kg: 70 });
    expect(await readHistory(ctx.store, KEY)).toBeUndefined();
    await raw.write([record(1, 1, { id: KEY.id })]);
    expect(await listHistories(ctx.store)).toEqual([]);
  });

  it("keeps at most MAX_HISTORY_VERSIONS versions, the newest ones", async () => {
    const { ctx } = setup();
    for (let kg = 0; kg < MAX_HISTORY_VERSIONS + 5; kg += 1) await putRecord(ctx, KEY, { kg });
    const history = await readHistory(ctx.store, KEY);
    expect(history?.versions).toHaveLength(MAX_HISTORY_VERSIONS);
    expect(history?.versions[0]?.data).toEqual({ kg: MAX_HISTORY_VERSIONS + 3 });
  });

  it("a deleted record keeps its versions and the history says it is deleted", async () => {
    const { ctx } = setup();
    await putRecord(ctx, KEY, { kg: 70 });
    await putRecord(ctx, KEY, { kg: 71 });
    await removeRecord(ctx, KEY);
    const history = await readHistory(ctx.store, KEY);
    expect(history?.versions.map((v) => v.data)).toEqual([{ kg: 71 }, { kg: 70 }]);
    expect(history?.current?.deleted).toBe(true);
  });

  it("remote versions that replace local ones are saved too", async () => {
    const { ctx } = setup();
    await putRecord(ctx, KEY, { kg: 70 });
    await ctx.store.applyRemote([{ ...KEY, data: { kg: 99 }, hlc: stamp(NOW + 5_000, 0, "dev-b"), deleted: false }]);
    expect((await readHistory(ctx.store, KEY))?.versions.map((v) => v.data)).toEqual([{ kg: 70 }]);
  });

  it("never reaches the outbox, a snapshot or a backup, and is not saved for its own records", async () => {
    const { ctx } = setup();
    await putRecord(ctx, KEY, { kg: 70 });
    await putRecord(ctx, KEY, { kg: 71 });
    expect((await ctx.store.outbox()).map((r) => r.collection)).toEqual(["weights"]);
    expect((await ctx.store.allRecords()).map((r) => r.collection)).toEqual(["weights"]);
    expect(await ctx.store.list(HISTORY_COLLECTION)).toHaveLength(1);
  });

  it("restoring a version is a new write that is itself undoable, and brings back a deleted record", async () => {
    const { ctx } = setup();
    await putRecord(ctx, KEY, { kg: 70 });
    await putRecord(ctx, KEY, { kg: 71 });
    await removeRecord(ctx, KEY);
    const old = (await readHistory(ctx.store, KEY))?.versions[1];
    expect(old).toBeDefined();
    const restored = await restoreVersion(ctx, KEY, old?.hlc ?? "");
    expect(restored.ok).toBe(true);
    expect(await ctx.store.get(KEY)).toMatchObject({ deleted: false, data: { kg: 70 } });
    expect((await ctx.store.outbox()).find((r) => r.id === KEY.id)?.data).toEqual({ kg: 70 });
    expect(await restoreVersion(ctx, KEY, "000000000000000:000000:nobody")).toMatchObject({ ok: false, error: { code: "version-not-found" } });
  });

  it("a saved version the collection no longer accepts is refused, not forced", async () => {
    const { ctx } = setup({ weights: z.object({ kg: z.number().max(100) }) });
    await putRecord(ctx, KEY, { kg: 70 });
    await putRecord(ctx, KEY, { kg: 71 });
    const history = await readHistory(ctx.store, KEY);
    // A version of an older shape: written straight to the store, the way an old app would have left it.
    await ctx.store.write([{ collection: HISTORY_COLLECTION, id: (await ctx.store.list(HISTORY_COLLECTION))[0]?.id ?? "", data: { collection: history?.collection ?? "", recordId: history?.recordId ?? "", versions: [{ hlc: stamp(1), savedAt: 1, data: { kg: "heavy" } }] }, hlc: stamp(NOW + 10_000), deleted: false }]);
    expect(await restoreVersion(ctx, KEY, stamp(1))).toMatchObject({ ok: false, error: { code: "invalid-record" } });
  });

  it("refuses a store that does not declare the history as local-only", () => {
    expect(() => withHistory(createMemoryStore(), () => NOW)).toThrow(/local-only/);
  });
});

describe("change history on IndexedDB", () => {
  it("works over the real store: versions saved, history kept out of the outbox and emptied by erase", async () => {
    await import("fake-indexeddb/auto");
    const { IDBFactory } = await import("fake-indexeddb");
    const { openIndexedDbStore } = await import("./idb-store");
    globalThis.indexedDB = new IDBFactory();
    const store = await openIndexedDbStore("history-test", { localOnly: [HISTORY_COLLECTION] });
    const ctx = makeContext(withHistory(store, () => NOW));
    await putRecord(ctx, KEY, { kg: 70 });
    await putRecord(ctx, KEY, { kg: 71 });
    expect((await readHistory(ctx.store, KEY))?.versions.map((v) => v.data)).toEqual([{ kg: 70 }]);
    expect((await store.outbox()).map((r) => r.collection)).toEqual(["weights"]);
    await store.eraseAll();
    expect(await listHistories(store)).toEqual([]);
    store.close();
  });
});
