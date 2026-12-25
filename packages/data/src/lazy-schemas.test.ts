import { describe, expect, it } from "vitest";
import { z } from "zod";
import { exportBackup, importBackup } from "./backup";
import { putRecord, putRecords } from "./context";
import { ingestRemote } from "./ingest";
import { createLazySchemas, SchemasNotLoadedError } from "./lazy-schemas";
import { createMemoryStore } from "./memory-store";
import { validateRecord } from "./record";
import { makeContext, record, stamp, uuid } from "./test-support/fixtures";

const SCHEMAS = { weights: z.object({ kg: z.number() }).strict() };
const KEY = { collection: "weights", id: uuid(1) };

function lazyContext() {
  let loads = 0;
  const lazy = createLazySchemas(async () => {
    loads += 1;
    return SCHEMAS;
  });
  const ctx = { ...makeContext(createMemoryStore()), schemas: lazy.schemas, loadSchemas: lazy.load };
  return { ctx, lazy, loads: () => loads };
}

describe("lazy schemas", () => {
  it("refuses to validate before they are loaded (never treats an unloaded collection as free)", () => {
    const { lazy } = lazyContext();
    expect(() => validateRecord(record(1, 10), lazy.schemas)).toThrow(SchemasNotLoadedError);
    expect(lazy.loaded).toBe(false);
  });

  it("loads once, however many callers ask, and then validates like the plain map", async () => {
    const { lazy, loads } = lazyContext();
    await Promise.all([lazy.load(), lazy.load()]);
    await lazy.load();
    expect(loads()).toBe(1);
    expect(lazy.loaded).toBe(true);
    expect(validateRecord(record(1, 10), lazy.schemas).ok).toBe(true);
    const bad = validateRecord(record(1, 10, { data: { kg: "x" } }), lazy.schemas);
    expect(bad.ok).toBe(false);
  });

  it("a failed load can be retried", async () => {
    let attempts = 0;
    const lazy = createLazySchemas(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("offline");
      return SCHEMAS;
    });
    await expect(lazy.load()).rejects.toThrow("offline");
    await lazy.load();
    expect(lazy.loaded).toBe(true);
  });

  it("putRecord and putRecords load them first and still reject invalid data", async () => {
    const { ctx } = lazyContext();
    expect((await putRecord(ctx, KEY, { kg: 70 })).ok).toBe(true);
    const bad = await putRecord(ctx, { ...KEY, id: uuid(2) }, { kg: "x" });
    expect(bad.ok).toBe(false);
    const { ctx: second } = lazyContext();
    const many = await putRecords(second, [{ key: KEY, data: { kg: "x" } }]);
    expect(many.ok).toBe(false);
  });

  it("a remote row is validated against the schema that was not loaded yet, and quarantined if invalid", async () => {
    const { ctx } = lazyContext();
    const summary = await ingestRemote(ctx, [record(1, 10), record(2, 11, { data: { kg: "x" } })]);
    expect(summary.ok && summary.value).toMatchObject({ applied: 1, quarantined: 1 });
  });

  it("a backup is checked with the loaded schemas", async () => {
    const { ctx } = lazyContext();
    await putRecord(ctx, KEY, { kg: 70 });
    const text = await exportBackup(ctx);
    const { ctx: fresh } = lazyContext();
    const imported = await importBackup(fresh, text);
    expect(imported.ok).toBe(true);
    expect(stamp(1)).toBeTruthy();
  });
});
