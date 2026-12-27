import { z } from "zod";
import { describe, expect, it } from "vitest";
import { checkRecord, commitRecords, MAX_FUTURE_STAMP_MS, putRecord, putRecords, removeRecord, seedClock } from "./context";
import { compareHlc, HlcClock } from "./hlc";
import { createMemoryStore } from "./memory-store";
import { StorageFullError } from "./idb-store";
import { validateRecord } from "./record";
import { makeContext, NOW, record, stamp, uuid } from "./test-support/fixtures";

const KEY = { collection: "weights", id: uuid(1) };

describe("record validation", () => {
  const good = record(1, 100);

  it("accepts a well formed record", () => {
    expect(validateRecord(good)).toEqual({ ok: true, value: good });
  });

  it.each([
    ["a missing field", { collection: "weights", id: uuid(1), data: 1, deleted: false }, "hlc"],
    ["a malformed stamp", { ...good, hlc: "1:2:a" }, "hlc"],
    ["an id that is not a UUID", { ...good, id: "weights-1" }, "id"],
    ["an upper-case id (a key has one spelling)", { ...good, id: uuid(10).toUpperCase() }, "id"],
    ["a collection with bad characters", { ...good, collection: "My Weights" }, "collection"],
    ["data JSON cannot carry", { ...good, data: { kg: Number.NaN } }, "data"],
    ["undefined data (null is a value, missing is not)", { ...good, data: undefined }, "data"],
    ["a non-boolean tombstone flag", { ...good, deleted: "no" }, "deleted"],
    ["something that is not an object", "weights", "(root)"],
  ])("rejects %s with a readable reason", (_, input, field) => {
    const result = validateRecord(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain(field);
  });

  it("applies a collection schema to live records but not to tombstones", () => {
    const schemas = { weights: z.object({ kg: z.number().positive() }) };
    expect(validateRecord(record(1, 100, { data: { kg: -1 } }), schemas).ok).toBe(false);
    expect(validateRecord(record(1, 100, { data: null, deleted: true }), schemas).ok).toBe(true);
    expect(validateRecord(record(1, 100, { collection: "meals", data: { anything: true } }), schemas).ok).toBe(true);
  });

  it("keeps the original data: a schema that strips fields does not strip the stored value", () => {
    const schemas = { weights: z.object({ kg: z.number() }) };
    const withFutureField = record(1, 100, { data: { kg: 70, addedByNewerApp: "x" } });
    const result = validateRecord(withFutureField, schemas);
    expect(result).toEqual({ ok: true, value: withFutureField });
  });
});

describe("stamps from outside", () => {
  it("refuses a stamp more than a day ahead: it would drag the clock where the server rejects every write", () => {
    const ctx = makeContext(createMemoryStore());
    expect(checkRecord(ctx, record(1, NOW + MAX_FUTURE_STAMP_MS)).ok).toBe(true);
    const poisoned = checkRecord(ctx, record(1, NOW + MAX_FUTURE_STAMP_MS + 1));
    expect(poisoned).toEqual({ ok: false, error: "hlc: stamp is more than 24 hours in the future" });
  });
});

describe("local writes", () => {
  it("stamps from the clock, stores in the archive and the outbox, and reads back", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store);
    const put = await putRecord(ctx, KEY, { kg: 71.2 });
    expect(put.ok && put.value.hlc).toBe(stamp(NOW, 0));
    expect(await store.get(KEY)).toMatchObject({ data: { kg: 71.2 }, deleted: false });
    expect(await store.outbox()).toHaveLength(1);
  });

  it("refuses invalid data without touching the store", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store, { schemas: { weights: z.object({ kg: z.number() }) } });
    const put = await putRecord(ctx, KEY, { kg: "heavy" });
    expect(put).toMatchObject({ ok: false, error: { code: "invalid-record" } });
    expect(await store.allRecords()).toEqual([]);
    expect(await store.outbox()).toEqual([]);
  });

  it("putRecords writes several records as one operation: all of them or none", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store, { schemas: { weights: z.object({ kg: z.number() }) } });
    const a = { collection: "weights", id: uuid(11) };
    const b = { collection: "weights", id: uuid(12) };
    const ok = await putRecords(ctx, [{ key: a, data: { kg: 70 } }, { key: b, data: { kg: 71 } }]);
    expect(ok.ok && ok.value.map((r) => r.id)).toEqual([uuid(11), uuid(12)]);
    expect(ok.ok && ok.value[0] !== undefined && ok.value[1] !== undefined && ok.value[0].hlc < ok.value[1].hlc).toBe(true);
    expect(await store.outbox()).toHaveLength(2);

    const before = (await store.allRecords()).length;
    const bad = await putRecords(ctx, [{ key: { collection: "weights", id: uuid(13) }, data: { kg: 72 } }, { key: { collection: "weights", id: uuid(14) }, data: { kg: "heavy" } }]);
    expect(bad).toMatchObject({ ok: false, error: { code: "invalid-record" } });
    expect(bad.ok === false && bad.error.code === "invalid-record" && bad.error.reason).toContain("#2");
    expect((await store.allRecords()).length).toBe(before); // the valid first record was not written either
    expect(await putRecords(ctx, [])).toEqual({ ok: true, value: [] });
  });

  it("commitRecords replaces some records and deletes others in one write, or touches nothing", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store, { schemas: { weights: z.object({ kg: z.number() }) } });
    const a = { collection: "weights", id: uuid(21) };
    const b = { collection: "weights", id: uuid(22) };
    await putRecords(ctx, [{ key: a, data: { kg: 70 } }, { key: b, data: { kg: 71 } }]);

    const bad = await commitRecords(ctx, { puts: [{ key: a, data: { kg: "heavy" } }], removes: [b] });
    expect(bad).toMatchObject({ ok: false, error: { code: "invalid-record" } });
    expect((await store.get(b))?.deleted).toBe(false); // the delete was not applied either
    expect((await store.get(a))?.data).toEqual({ kg: 70 });

    expect((await commitRecords(ctx, { puts: [{ key: a, data: { kg: 72 } }], removes: [a] })).ok).toBe(false); // the same key cannot be both

    const done = await commitRecords(ctx, { puts: [{ key: a, data: { kg: 72 } }], removes: [b, { collection: "weights", id: uuid(23) }] });
    expect(done.ok && done.value).toHaveLength(2); // the key that never existed is left alone
    expect((await store.get(a))?.data).toEqual({ kg: 72 });
    expect((await store.get(b))?.deleted).toBe(true);
    expect(await commitRecords(ctx, { puts: [], removes: [b] })).toEqual({ ok: true, value: [] });
  });

  it("putRecords writes nothing when one record is stale (audit, suspect 1: confirmed)", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store);
    // A row stamped ahead of this device's clock (another device a few minutes ahead, or a clock moved back): a
    // write stamped now loses to it.
    const ahead = record(21, NOW + 60_000);
    await store.write([ahead]);
    const result = await putRecords(ctx, [{ key: { collection: "weights", id: uuid(20) }, data: { kg: 70 } }, { key: { collection: "weights", id: uuid(21) }, data: { kg: 71 } }]);
    expect(result).toEqual({ ok: false, error: { code: "stale" } });
    // One operation: the first record (a meal log entry, say) is not written without the second (its stock movement).
    expect(await store.get({ collection: "weights", id: uuid(20) })).toBeUndefined();
    expect(await store.get({ collection: "weights", id: uuid(21) })).toEqual(ahead);
  });

  it("deletes with a newer tombstone that reaches the outbox, and hides it from lists", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store);
    await putRecord(ctx, KEY, { kg: 70 });
    const removed = await removeRecord(ctx, KEY);
    expect(removed.ok && removed.value).toMatchObject({ deleted: true, data: null });
    expect(await store.list("weights")).toEqual([]);
    const [pending] = await store.outbox();
    expect(pending?.deleted).toBe(true);
    expect(await removeRecord(ctx, KEY)).toEqual({ ok: false, error: { code: "not-found" } });
    expect(await removeRecord(ctx, { collection: "weights", id: uuid(99) })).toEqual({ ok: false, error: { code: "not-found" } });
  });
});

describe("clock after a restart", () => {
  it("does not lose a write to the stamp already stored when the device clock is behind (bug reproduced, then fixed by seeding)", async () => {
    const store = createMemoryStore();
    // Stored earlier by this device while its clock was ahead (or by a restore).
    await store.write([record(1, NOW + 5_000)]);
    const restarted = makeContext(store);

    const unseeded = await putRecord(restarted, KEY, { kg: 1 });
    expect(unseeded).toEqual({ ok: false, error: { code: "stale" } });

    await seedClock(restarted);
    const seeded = await putRecord(restarted, KEY, { kg: 1 });
    expect(seeded.ok && compareHlc(seeded.value.hlc, stamp(NOW + 5_000))).toBe(1);
  });

  it("seeding an empty store leaves the clock alone", async () => {
    const ctx = makeContext(createMemoryStore());
    await seedClock(ctx);
    expect(ctx.clock.tick()).toBe(new HlcClock("dev-a", () => NOW).tick());
  });
});

describe("a device out of space", () => {
  const full = () => ({ ...createMemoryStore(), write: async () => Promise.reject(new StorageFullError(new Error("QuotaExceededError"))) });

  it("is an answer, not an exception: callers keep their own «not saved» path and never stay stuck on «saving»", async () => {
    const ctx = makeContext(full());
    expect(await putRecord(ctx, KEY, { kg: 70 })).toEqual({ ok: false, error: { code: "storage-full" } });
    expect(await putRecords(ctx, [{ key: KEY, data: { kg: 70 } }])).toEqual({ ok: false, error: { code: "storage-full" } });
  });

  it("also when removing a record that exists", async () => {
    const inner = createMemoryStore();
    const ctx = makeContext(inner);
    await putRecord(ctx, KEY, { kg: 70 });
    const fullCtx = makeContext({ ...inner, write: full().write });
    expect(await removeRecord(fullCtx, KEY)).toEqual({ ok: false, error: { code: "storage-full" } });
  });

  it("other failures still surface as failures", async () => {
    const ctx = makeContext({ ...createMemoryStore(), write: async () => Promise.reject(new Error("boom")) });
    await expect(putRecord(ctx, KEY, { kg: 70 })).rejects.toThrow("boom");
  });
});
