import { describe, expect, it } from "vitest";
import { z } from "zod";
import { putRecord } from "./context";
import { compareHlc } from "./hlc";
import { ingestRemote, recoverQuarantined } from "./ingest";
import { createMemoryStore } from "./memory-store";
import { makeContext, NOW, record, stamp, uuid } from "./test-support/fixtures";

describe("ingestRemote", () => {
  it("applies valid rows and moves the cursor", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store);
    const summary = await ingestRemote(ctx, [record(1, 100), record(2, 100)], 5);
    expect(summary).toEqual({ ok: true, value: { applied: 2, ignored: 0, quarantined: 0 } });
    expect(await store.cursor()).toBe(5);
    expect(await store.outbox()).toEqual([]);
  });

  it("quarantines invalid rows with reason and original payload, applies the rest, and still advances the cursor", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store);
    const broken = { collection: "weights", id: uuid(2), data: { kg: 70 }, deleted: false };
    const summary = await ingestRemote(ctx, [record(1, 100), broken, "not even an object"], 9);
    expect(summary).toEqual({ ok: true, value: { applied: 1, ignored: 0, quarantined: 2 } });
    expect(await store.cursor()).toBe(9);
    expect((await store.list("weights")).map((r) => r.id)).toEqual([uuid(1)]);

    const entries = await store.listQuarantine();
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ source: "remote", code: "invalid-record", payload: broken, quarantinedAt: NOW });
    expect(entries[0]?.reason).toContain("rows[1]");
    expect(entries[0]?.reason).toContain("hlc");
    expect(entries[1]?.payload).toBe("not even an object");
  });

  it("is idempotent: the same page twice is the same as once", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store);
    const page = [record(1, 100), record(2, 200)];
    await ingestRemote(ctx, page, 4);
    const again = await ingestRemote(ctx, page, 4);
    expect(again).toEqual({ ok: true, value: { applied: 0, ignored: 2, quarantined: 0 } });
    expect(await store.allRecords()).toEqual(page);
  });

  it("makes later local writes order after what was pulled", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store);
    // Another device's clock is a few seconds ahead of ours.
    const remote = record(1, NOW + 5_000, { data: { kg: 80 } });
    await ingestRemote(ctx, [remote], 1);
    const mine = await putRecord(ctx, { collection: "weights", id: uuid(1) }, { kg: 71 });
    expect(mine.ok && compareHlc(mine.value.hlc, remote.hlc)).toBe(1);
    expect((await store.get({ collection: "weights", id: uuid(1) }))?.data).toEqual({ kg: 71 });
  });

  it("does not let a poisoned stamp reach the archive or the clock", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store);
    const summary = await ingestRemote(ctx, [record(1, NOW * 10)], 2);
    expect(summary).toEqual({ ok: true, value: { applied: 0, ignored: 0, quarantined: 1 } });
    expect(await store.allRecords()).toEqual([]);
    expect(ctx.clock.tick() < stamp(NOW * 10)).toBe(true);
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("refuses the cursor %s and applies nothing", async (cursor) => {
    const store = createMemoryStore();
    const result = await ingestRemote(makeContext(store), [record(1, 100)], cursor);
    expect(result).toEqual({ ok: false, error: { code: "invalid-cursor" } });
    expect(await store.allRecords()).toEqual([]);
    expect(await store.cursor()).toBe(0);
  });
});

describe("recoverQuarantined", () => {
  it("takes a corrected row back and removes it from quarantine", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store);
    const noStamp = { collection: "weights", id: uuid(1), data: { kg: 71 }, deleted: false };
    await ingestRemote(ctx, [noStamp], 1);
    const [entry] = await store.listQuarantine();

    expect((await recoverQuarantined(ctx, entry?.id ?? "")).ok).toBe(false);
    expect(await store.listQuarantine()).toHaveLength(1);

    const fixed = await recoverQuarantined(ctx, entry?.id ?? "", { ...noStamp, hlc: stamp(100) });
    expect(fixed).toEqual({ ok: true, value: record(1, 100) });
    expect(await store.get({ collection: "weights", id: uuid(1) })).toEqual(record(1, 100));
    expect(await store.listQuarantine()).toEqual([]);
    expect(await store.outbox()).toEqual([]);
  });

  it("writes a recovered backup row locally, so it also reaches the outbox", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store);
    await store.quarantine([{ id: uuid(40), source: "backup", code: "invalid-record", reason: "x", payload: record(1, 100), quarantinedAt: 1 }]);
    expect((await recoverQuarantined(ctx, uuid(40))).ok).toBe(true);
    expect(await store.outbox()).toEqual([record(1, 100)]);
  });

  it("reports an unknown id and refuses a whole-file entry", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store);
    expect(await recoverQuarantined(ctx, uuid(77))).toEqual({ ok: false, error: { code: "not-found" } });
    await store.quarantine([{ id: uuid(41), source: "backup", code: "checksum-mismatch", reason: "x", payload: "{}", quarantinedAt: 1 }]);
    expect(await recoverQuarantined(ctx, uuid(41))).toMatchObject({ ok: false, error: { code: "not-recoverable" } });
  });
});

describe("ingestRemote never throws on a hostile row (audit A1)", () => {
  const deep = (levels: number): unknown => {
    let value: unknown = 1;
    for (let i = 0; i < levels; i++) value = { a: value };
    return value;
  };

  it("quarantines a row nested 5000 levels deep, applies the others and advances the cursor", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store);
    const hostile = { ...record(2, 100), data: deep(5000) };
    const summary = await ingestRemote(ctx, [record(1, 100), hostile, record(3, 100)], 7);
    expect(summary).toEqual({ ok: true, value: { applied: 2, ignored: 0, quarantined: 1 } });
    expect(await store.cursor()).toBe(7);
    const [entry] = await store.listQuarantine();
    expect(entry).toMatchObject({ source: "remote", code: "invalid-record" });
    expect(entry?.reason).toMatch(/^rows\[1\]: data: nested deeper than 64/);
    // Too deep to store as an object: the payload is kept whole as its JSON text.
    expect(typeof entry?.payload === "string" && entry.payload.startsWith('{"collection":"weights","data":{"a":{"a":')).toBe(true);
  });

  it("turns any exception thrown while checking a row into a quarantine entry", async () => {
    const store = createMemoryStore();
    const throwing = z.unknown().transform(() => {
      throw new Error("schema exploded");
    });
    const ctx = makeContext(store, { schemas: { notes: throwing } });
    const summary = await ingestRemote(ctx, [record(1, 100), record(2, 100, { collection: "notes" })], 3);
    expect(summary).toEqual({ ok: true, value: { applied: 1, ignored: 0, quarantined: 1 } });
    expect(await store.cursor()).toBe(3);
    expect((await store.listQuarantine())[0]?.reason).toBe("rows[1]: validation failed: schema exploded");
  });
});
