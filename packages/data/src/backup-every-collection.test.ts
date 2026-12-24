import { describe, expect, it } from "vitest";
import { exportBackup, importBackup, restoreBackup } from "./backup";
import { EXPORT_COLLECTIONS, EXPORT_EXCLUDED_COLLECTIONS, exportTables } from "./export-tables";
import { createMemoryStore } from "./memory-store";
import { compareKeys, validateRecord, type StoredRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { EVERY_COLLECTION_NAMES, everyCollectionRecords, RETIRED_COLLECTION_NAMES } from "./test-support/every-collection";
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
    const broken = rows.map((r) => (r.collection === "personal_records" ? { ...r, data: { kind: "nonsense" } } : r));
    const source = makeContext(createMemoryStore());
    await source.store.write(broken);
    const target = makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    const restored = await restoreBackup(target, await exportBackup(source));
    expect(restored.ok && restored.value).toMatchObject({ restored: rows.length - 1, quarantined: 1 });
    expect((await target.store.list("personal_records")).length).toBe(0);
  });
});

describe("every collection reaches the table export (CSV)", () => {
  it("each collection has a table or is excluded on purpose, and the fixture exports with nothing skipped", () => {
    const covered = new Set([...EXPORT_COLLECTIONS, ...EXPORT_EXCLUDED_COLLECTIONS, ...RETIRED_COLLECTION_NAMES, "checkin_skips"]);
    for (const name of EVERY_COLLECTION_NAMES) expect(covered.has(name), name).toBe(true);
    const result = exportTables(everyCollectionRecords(), { header: (table, column) => `${table}.${column}` });
    expect(result.skipped).toEqual([]);
  });
});

describe("a collection whose module was removed (race_goals, 24/12/2026) is carried, never lost and never read", () => {
  const retired = (): StoredRecord[] => sortedRecords().filter((r) => RETIRED_COLLECTION_NAMES.includes(r.collection));
  // An old backup may hold a record of the removed module in ANY shape (valid, extended by a newer app, or already broken): none of them may stop a restore or vanish.
  const oldBackupRecords = (): StoredRecord[] => [
    ...retired(),
    { collection: "race_goals", id: "00000000-0000-4000-8000-0000000000a1", data: { id: "00000000-0000-4000-8000-0000000000a1", name: "" }, hlc: "000000000000001:000000:dev-a", deleted: false },
    { collection: "race_goals", id: "00000000-0000-4000-8000-0000000000a2", data: null, hlc: "000000000000002:000000:dev-a", deleted: true },
  ];

  it("the app registers no schema for it: no bridge, no screen", () => {
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).not.toContain("race_goals");
    expect(EXPORT_COLLECTIONS).not.toContain("race_goals");
  });

  it("restore of a backup that holds race records succeeds, loses none, quarantines none and queues them for sync", async () => {
    const source = makeContext(createMemoryStore());
    await source.store.write(oldBackupRecords());
    const text = await exportBackup(source);
    const target = makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    const restored = await restoreBackup(target, text);
    expect(restored.ok && restored.value).toMatchObject({ restored: oldBackupRecords().length, quarantined: 0 });
    expect(await target.store.list("race_goals")).toEqual(await source.store.list("race_goals"));
    expect((await target.store.outbox()).filter((r) => r.collection === "race_goals")).toHaveLength(oldBackupRecords().length);
    // The unknown field of a newer app survives, byte for byte.
    expect((await target.store.list("race_goals")).find((r) => r.id === retired()[0]?.id)?.data).toMatchObject({ futureField: { kept: true } });
    expect(await exportBackup(target)).toBe(text);
  });

  it("import (merge) keeps them too, and the table export ignores them without a skipped line", async () => {
    const source = makeContext(createMemoryStore());
    await source.store.write(oldBackupRecords());
    const target = makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    const summary = await importBackup(target, await exportBackup(source));
    expect(summary.ok && summary.value).toMatchObject({ written: oldBackupRecords().length, quarantined: 0 });
    expect(exportTables(await target.store.allRecords(), { header: (table, column) => `${table}.${column}` }).skipped).toEqual([]);
  });
});
