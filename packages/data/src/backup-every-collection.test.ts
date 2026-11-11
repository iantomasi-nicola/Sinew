import { describe, expect, it } from "vitest";
import { exportBackup, importBackup, restoreBackup } from "./backup";
import { EXPORT_COLLECTIONS, EXPORT_EXCLUDED_COLLECTIONS, exportTables } from "./export-tables";
import { createMemoryStore } from "./memory-store";
import { compareKeys, validateRecord, type StoredRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { EVERY_COLLECTION_NAMES, everyCollectionRecords } from "./test-support/every-collection";
import { makeContext } from "./test-support/fixtures";

// Synthetic data only. This file is the safety net of the 7-day trial: a collection that exists in the app but is
// missing from the export, the restore or the sync outbox would silently lose the person's data, so it fails here.

const sortedRecords = (): StoredRecord[] => everyCollectionRecords().sort(compareKeys);

async function seeded() {
  const ctx = makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
  await ctx.store.write(sortedRecords());
  return ctx;
}

describe("every collection survives backup and restore", () => {
  it("the fixture has a valid record for every collection the app knows (a new collection must be added to it)", () => {
    const names = new Set(everyCollectionRecords().map((r) => r.collection));
    expect([...names].sort()).toEqual([...EVERY_COLLECTION_NAMES]);
    for (const record of everyCollectionRecords()) {
      const checked = validateRecord(record, ALL_DOMAIN_COLLECTION_SCHEMAS);
      expect(checked.ok, `${record.collection}: ${checked.ok ? "" : checked.error}`).toBe(true);
    }
  });

  it("the file holds every collection, the tombstone included", async () => {
    const file = JSON.parse(await exportBackup(await seeded())) as { records: StoredRecord[] };
    expect([...new Set(file.records.map((r) => r.collection))].sort()).toEqual([...EVERY_COLLECTION_NAMES]);
    expect(file.records).toHaveLength(everyCollectionRecords().length);
    expect(file.records.filter((r) => r.deleted)).toHaveLength(1);
  });

  it("restore into an empty device gives back identical records, collection by collection, and the same file", async () => {
    const source = await seeded();
    const text = await exportBackup(source);
    const target = makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    const restored = await restoreBackup(target, text);
    expect(restored.ok && restored.value).toMatchObject({ restored: everyCollectionRecords().length, quarantined: 0 });
    for (const name of EVERY_COLLECTION_NAMES) {
      expect(await target.store.list(name), name).toEqual(await source.store.list(name));
    }
    expect(await exportBackup(target)).toBe(text);
  });

  it("restore over a device that already holds other data replaces it with exactly the file", async () => {
    const text = await exportBackup(await seeded());
    const target = makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    await target.store.write([{ collection: "meal_log", id: "00000000-0000-4000-8000-0000000000ff", data: { stale: true }, hlc: "000000000000001:000000:dev-b", deleted: false }]);
    await restoreBackup(target, text);
    expect(await target.store.allRecords()).toEqual(sortedRecords());
  });

  it("every restored row reaches the outbox, so every collection syncs to the other devices", async () => {
    const target = makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    await restoreBackup(target, await exportBackup(await seeded()));
    const queued = await target.store.outbox();
    expect([...new Set(queued.map((r) => r.collection))].sort()).toEqual([...EVERY_COLLECTION_NAMES]);
    expect([...queued].sort(compareKeys)).toEqual(await target.store.allRecords());
  });

  it("import (merge) brings every collection into a device that has none", async () => {
    const target = makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    const summary = await importBackup(target, await exportBackup(await seeded()));
    expect(summary.ok && summary.value).toMatchObject({ written: everyCollectionRecords().length, quarantined: 0 });
    expect([...new Set((await target.store.allRecords()).map((r) => r.collection))].sort()).toEqual([...EVERY_COLLECTION_NAMES]);
  });

  it("a record whose collection schema rejects it is quarantined, not restored, and the others still come back", async () => {
    const rows = sortedRecords();
    const broken = rows.map((r) => (r.collection === "race_goals" ? { ...r, data: { name: "" } } : r));
    const source = makeContext(createMemoryStore());
    await source.store.write(broken);
    const target = makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    const restored = await restoreBackup(target, await exportBackup(source));
    expect(restored.ok && restored.value).toMatchObject({ restored: rows.length - 1, quarantined: 1 });
    expect((await target.store.list("race_goals")).length).toBe(0);
  });
});

describe("every collection reaches the table export (CSV)", () => {
  it("each collection has a table or is excluded on purpose, and the fixture exports with nothing skipped", () => {
    const covered = new Set([...EXPORT_COLLECTIONS, ...EXPORT_EXCLUDED_COLLECTIONS, "checkin_skips"]);
    for (const name of EVERY_COLLECTION_NAMES) expect(covered.has(name), name).toBe(true);
    const result = exportTables(everyCollectionRecords(), { header: (table, column) => `${table}.${column}` });
    expect(result.skipped).toEqual([]);
  });
});
