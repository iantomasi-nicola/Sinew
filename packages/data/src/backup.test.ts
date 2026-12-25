import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { BACKUP_FORMAT, exportBackup, importBackup, inspectBackup, restoreBackup, undoRestore } from "./backup";
import { putRecord, removeRecord } from "./context";
import { canonicalJson } from "./json";
import { createMemoryStore } from "./memory-store";
import { compareKeys, type StoredRecord } from "./record";
import { makeContext, NOW, record, stamp, uuid } from "./test-support/fixtures";

const KEY = { collection: "weights", id: uuid(1) };

/** A backup file with a CORRECT checksum around arbitrary rows, to test row-level validation alone. */
async function signedBackup(rows: readonly unknown[], version = 1): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalJson(rows as never)));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  // canonicalJson, not JSON.stringify, writes the rows: it also writes rows too deep for JSON.stringify (audit A1).
  return `{"format":${JSON.stringify(BACKUP_FORMAT)},"version":${version},"exportedAt":${NOW},"checksum":"sha256:${hex}","records":${canonicalJson(rows as never)}}`;
}

async function populated(): Promise<ReturnType<typeof makeContext>> {
  const ctx = makeContext(createMemoryStore());
  await putRecord(ctx, KEY, { kg: 70.5, note: null });
  await putRecord(ctx, { collection: "weights", id: uuid(2) }, { kg: 71 });
  await putRecord(ctx, { collection: "meals", id: uuid(3) }, { items: [{ name: "oats", g: 80 }] });
  await removeRecord(ctx, { collection: "weights", id: uuid(2) });
  return ctx;
}

describe("export", () => {
  it("writes a versioned, checksummed file with every record, tombstones included, in key order", async () => {
    const file = JSON.parse(await exportBackup(await populated())) as Record<string, unknown>;
    expect(file).toMatchObject({ format: "sinew-backup", version: 1, exportedAt: NOW });
    expect(file["checksum"]).toMatch(/^sha256:[0-9a-f]{64}$/);
    const rows = file["records"] as StoredRecord[];
    expect(rows.map((r) => `${r.collection}/${r.id}`)).toEqual([`meals/${uuid(3)}`, `weights/${uuid(1)}`, `weights/${uuid(2)}`]);
    expect(rows[2]).toMatchObject({ deleted: true, data: null });
  });

  it("never contains device secrets, even when they are stored", async () => {
    const ctx = await populated();
    await ctx.store.setSecret("intervals", "SYNTHETIC-SECRET-VALUE");
    await ctx.store.setSecret("scale-bind-key", "SYNTHETIC-BIND-KEY");
    const text = await exportBackup(ctx);
    expect(text).not.toContain("SYNTHETIC");
    const target = makeContext(createMemoryStore());
    await restoreBackup(target, text);
    expect(await target.store.secrets()).toEqual({});
  });
});

describe("restore", () => {
  it("round-trips identically: same records, same file", async () => {
    const source = await populated();
    const text = await exportBackup(source);
    const target = makeContext(createMemoryStore());
    const restored = await restoreBackup(target, text);
    expect(restored.ok && restored.value).toMatchObject({ restored: 3, quarantined: 0 });
    expect(await target.store.allRecords()).toEqual(await source.store.allRecords());
    expect(await exportBackup(target)).toBe(text);
  });

  it("round-trips any data (property): backup then restore gives the same records and the same file", async () => {
    const json = fc.jsonValue();
    const row = fc.record({ n: fc.integer({ min: 1, max: 12 }), wall: fc.integer({ min: 1, max: NOW }), collection: fc.constantFrom("weights", "meals", "sets"), data: json.filter((v) => v !== null), deleted: fc.boolean() });
    await fc.assert(
      fc.asyncProperty(fc.array(row, { maxLength: 15 }), async (rows) => {
        const source = makeContext(createMemoryStore());
        // `fc.jsonValue()` may produce -0 and other values that JSON text does not preserve: normalise like the wire does.
        const records = rows.map((r): StoredRecord => ({ collection: r.collection, id: uuid(r.n), data: r.deleted ? null : (JSON.parse(JSON.stringify(r.data)) as StoredRecord["data"]), hlc: stamp(r.wall), deleted: r.deleted }));
        await source.store.applyRemote(records);
        const text = await exportBackup(source);
        const target = makeContext(createMemoryStore());
        const restored = await restoreBackup(target, text);
        expect(restored.ok).toBe(true);
        expect(await target.store.allRecords()).toEqual(await source.store.allRecords());
        expect(await exportBackup(target)).toBe(text);
      }),
      { numRuns: 60 },
    );
  });

  it("stores a restore point of the previous state BEFORE overwriting, and undo brings everything back", async () => {
    const ctx = await populated();
    await ctx.store.applyRemote([], 11);
    const before = { records: await ctx.store.allRecords(), outbox: await ctx.store.outbox(), cursor: await ctx.store.cursor() };

    const other = makeContext(createMemoryStore());
    await putRecord(other, { collection: "weights", id: uuid(8) }, { kg: 60 });
    const restored = await restoreBackup(ctx, await exportBackup(other));
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;

    expect((await ctx.store.allRecords()).map((r) => r.id)).toEqual([uuid(8)]);
    expect(await ctx.store.cursor()).toBe(0);
    expect(restored.value.restorePoint).toMatchObject({ reason: "restore", recordCount: 3 });
    expect((await ctx.store.getRestorePoint(restored.value.restorePoint.id))?.snapshot).toEqual(before);

    const undone = await undoRestore(ctx, restored.value.restorePoint.id);
    expect(undone.ok).toBe(true);
    expect({ records: await ctx.store.allRecords(), outbox: await ctx.store.outbox(), cursor: await ctx.store.cursor() }).toEqual(before);

    // Undo overwrote too, so it left a point of its own: the undo can be undone.
    const redo = undone.ok ? undone.value : undefined;
    expect(redo).toMatchObject({ reason: "undo" });
    await undoRestore(ctx, redo?.id ?? "");
    expect((await ctx.store.allRecords()).map((r) => r.id)).toEqual([uuid(8)]);
  });

  it("puts every restored row in the outbox and restarts the cursor, so the cloud re-resolves them", async () => {
    const source = await populated();
    const target = makeContext(createMemoryStore());
    await target.store.applyRemote([], 40);
    await restoreBackup(target, await exportBackup(source));
    expect([...(await target.store.outbox())].sort(compareKeys)).toEqual(await target.store.allRecords());
    expect(await target.store.cursor()).toBe(0);
  });

  it("orders later local writes after the restored stamps", async () => {
    const source = makeContext(createMemoryStore());
    source.setNow(NOW + 3_600_000);
    await putRecord(source, KEY, { kg: 70 });
    const target = makeContext(createMemoryStore());
    await restoreBackup(target, await exportBackup(source));
    const mine = await putRecord(target, KEY, { kg: 71 });
    expect(mine).toMatchObject({ ok: true });
  });

  it("reports an unknown restore point", async () => {
    expect(await undoRestore(makeContext(createMemoryStore()), uuid(99))).toEqual({ ok: false, error: { code: "not-found" } });
  });
});

describe("a file that cannot be trusted is quarantined whole and nothing is overwritten", () => {
  async function expectRefused(text: string, code: string): Promise<void> {
    const ctx = await populated();
    const before = await ctx.store.allRecords();
    for (const run of [restoreBackup, importBackup]) {
      const result = await run(ctx, text);
      expect(result).toMatchObject({ ok: false, error: { code } });
    }
    expect(await ctx.store.allRecords()).toEqual(before);
    expect(await ctx.store.listRestorePoints()).toEqual([]);
    const entries = await ctx.store.listQuarantine();
    expect(entries).toHaveLength(2);
    // Visible: the reason, and the file exactly as received.
    expect(entries[0]).toMatchObject({ source: "backup", code, payload: text });
    expect(entries[0]?.reason.length).toBeGreaterThan(0);
  }

  it("malformed JSON (a truncated download)", async () => {
    const good = await exportBackup(await populated());
    await expectRefused(good.slice(0, good.length - 20), "malformed-json");
  });

  it("unknown version", async () => {
    await expectRefused(await signedBackup([], 2), "unsupported-version");
  });

  it("wrong checksum (a row changed after export)", async () => {
    const good = await exportBackup(await populated());
    await expectRefused(good.replace('"kg":70.5', '"kg":7.05'), "checksum-mismatch");
  });

  it.each([
    ["not an object", "[1,2,3]"],
    ["another format", JSON.stringify({ format: "other", version: 1 })],
    ["no records list", JSON.stringify({ format: BACKUP_FORMAT, version: 1, exportedAt: 1, checksum: `sha256:${"0".repeat(64)}` })],
    ["a version that is not a number", JSON.stringify({ format: BACKUP_FORMAT, version: "one" })],
  ])("invalid structure: %s", async (_, text) => {
    const ctx = await populated();
    const result = await restoreBackup(ctx, text);
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? "" : result.error.code).toMatch(/invalid-structure|unsupported-version/);
    expect(await ctx.store.listQuarantine()).toHaveLength(1);
  });
});

describe("a sound file with some bad rows: the valid rows go in, the bad ones are quarantined", () => {
  const good = record(1, 100);
  const missingField = { collection: "weights", id: uuid(2), data: { kg: 71 }, deleted: false };
  const badId = { ...record(3, 100), id: "nope" };
  const futureStamp = record(4, NOW * 10);

  it("restores the valid rows", async () => {
    const ctx = makeContext(createMemoryStore());
    const result = await restoreBackup(ctx, await signedBackup([good, missingField, badId, futureStamp, record(5, 100)]));
    expect(result.ok && result.value).toMatchObject({ restored: 2, quarantined: 3 });
    expect((await ctx.store.allRecords()).map((r) => r.id)).toEqual([uuid(1), uuid(5)]);
    const entries = await ctx.store.listQuarantine();
    expect(entries.map((e) => e.payload)).toEqual([missingField, badId, futureStamp]);
    expect(entries[0]?.reason).toMatch(/records\[1\].*hlc/);
    expect(entries.every((e) => e.source === "backup" && e.code === "invalid-record")).toBe(true);
  });

  it("imports the valid rows", async () => {
    const ctx = makeContext(createMemoryStore());
    const result = await importBackup(ctx, await signedBackup([good, missingField]));
    expect(result.ok && result.value).toEqual({ written: 1, stale: 0, quarantined: 1, skippedLocal: 0 });
    expect(await ctx.store.outbox()).toEqual([good]);
  });

  it("resolves a key that appears twice by stamp, not by position", async () => {
    const ctx = makeContext(createMemoryStore());
    const newer = record(1, 300, { data: { kg: 3 } });
    await restoreBackup(ctx, await signedBackup([newer, record(1, 100)]));
    expect(await ctx.store.allRecords()).toEqual([newer]);
  });
});

describe("import (merge)", () => {
  it("never overwrites a newer local version, writes older-or-missing ones through the outbox, and needs no restore point", async () => {
    const ctx = makeContext(createMemoryStore());
    const local = record(1, 500, { data: { kg: 99 } });
    await ctx.store.write([local]);
    const result = await importBackup(ctx, await signedBackup([record(1, 100), record(2, 100)]));
    expect(result.ok && result.value).toEqual({ written: 1, stale: 1, quarantined: 0, skippedLocal: 0 });
    expect(await ctx.store.get(KEY)).toEqual(local);
    expect(await ctx.store.get({ collection: "weights", id: uuid(2) })).toEqual(record(2, 100));
    expect((await ctx.store.outbox()).map((r) => r.id)).toEqual([uuid(2), uuid(1)]);
    expect(await ctx.store.listRestorePoints()).toEqual([]);
  });
});

describe("a hostile row never makes reading a backup throw (audit A1)", () => {
  const deep = (levels: number): unknown => {
    let value: unknown = 1;
    for (let i = 0; i < levels; i++) value = { a: value };
    return value;
  };

  it("quarantines a row nested 5000 levels deep and imports the others", async () => {
    const ctx = makeContext(createMemoryStore());
    const hostile = { ...record(2, 100), data: deep(5000) };
    const result = await importBackup(ctx, await signedBackup([record(1, 100), hostile]));
    expect(result.ok && result.value).toEqual({ written: 1, stale: 0, quarantined: 1, skippedLocal: 0 });
    const [entry] = await ctx.store.listQuarantine();
    expect(entry).toMatchObject({ source: "backup", code: "invalid-record" });
    expect(entry?.reason).toMatch(/^records\[1\]: data: nested deeper than 64/);
  });

  it("restores the valid rows of the same file", async () => {
    const ctx = makeContext(createMemoryStore());
    const result = await restoreBackup(ctx, await signedBackup([record(1, 100), { ...record(2, 100), data: deep(5000) }]));
    expect(result.ok && result.value).toMatchObject({ restored: 1, quarantined: 1 });
  });

  it("turns any exception thrown while checking a row into a quarantine entry", async () => {
    const throwing = z.unknown().transform(() => {
      throw new Error("schema exploded");
    });
    const ctx = makeContext(createMemoryStore(), { schemas: { notes: throwing } });
    const result = await importBackup(ctx, await signedBackup([record(1, 100), record(2, 100, { collection: "notes" })]));
    expect(result.ok && result.value).toEqual({ written: 1, stale: 0, quarantined: 1, skippedLocal: 0 });
    expect((await ctx.store.listQuarantine())[0]?.reason).toBe("records[1]: validation failed: schema exploded");
  });
});

describe("collection list and inspection (V1.6)", () => {
  it("the file lists every collection with live and deleted counts, and a list that does not match the rows refuses the file", async () => {
    const text = await exportBackup(await populated());
    const file = JSON.parse(text) as { collections: unknown };
    expect(file.collections).toEqual({ meals: { live: 1, deleted: 0 }, weights: { live: 1, deleted: 1 } });
    const lying = JSON.stringify({ ...JSON.parse(text), collections: { meals: { live: 9, deleted: 0 } } });
    const target = makeContext(createMemoryStore());
    expect(await inspectBackup(target, lying)).toMatchObject({ ok: false, error: { code: "checksum-mismatch" } });
  });

  it("a file from before the list existed is still read", async () => {
    const old = JSON.parse(await exportBackup(await populated())) as Record<string, unknown>;
    delete old["collections"];
    const target = makeContext(createMemoryStore());
    const inspected = await inspectBackup(target, JSON.stringify(old));
    expect(inspected.ok && inspected.value.valid).toBe(3);
  });

  it("inspection writes nothing: no records and no quarantine, and it counts invalid rows apart", async () => {
    const rows = [record(1, 100), { collection: "weights", id: "not-a-uuid", data: {}, hlc: stamp(1), deleted: false }];
    const target = makeContext(createMemoryStore());
    const inspected = await inspectBackup(target, await signedBackup(rows));
    expect(inspected.ok).toBe(true);
    if (!inspected.ok) return;
    expect(inspected.value).toMatchObject({ valid: 1, added: 1, replaced: 0, kept: 0, invalid: { count: 1 } });
    expect(inspected.value.invalid.samples[0]).toContain("records[1]");
    expect(await target.store.allRecords()).toEqual([]);
    expect(await target.store.listQuarantine()).toEqual([]);
  });

  it("tells added, replaced and kept apart, and agrees with what the import then does", async () => {
    const source = await populated();
    const text = await exportBackup(source);
    const target = makeContext(createMemoryStore());
    await putRecord(target, KEY, { kg: 1 });
    target.setNow(NOW - 100_000);
    await putRecord(target, { collection: "meals", id: uuid(3) }, { items: [] }); // older stamp than the file's
    const inspected = await inspectBackup(target, text);
    expect(inspected.ok).toBe(true);
    if (!inspected.ok) return;
    const { added, replaced, kept } = inspected.value;
    const summary = await importBackup(target, text);
    expect(summary.ok && summary.value.written).toBe(added + replaced);
    expect(summary.ok && summary.value.stale).toBe(kept);
  });
});

describe("round trip on synthetic data", () => {
  it("export, restore into an empty device, export again: the same rows and the same checksum", async () => {
    const first = await populated();
    const text = await exportBackup(first);
    const second = makeContext(createMemoryStore());
    const restored = await restoreBackup(second, text);
    expect(restored.ok).toBe(true);
    expect(await second.store.allRecords()).toEqual(await first.store.allRecords());
    const again = JSON.parse(await exportBackup(second)) as { checksum: string; collections: unknown };
    const original = JSON.parse(text) as { checksum: string; collections: unknown };
    expect(again.checksum).toBe(original.checksum);
    expect(again.collections).toEqual(original.collections);
  });
});
