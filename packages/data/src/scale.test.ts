import { describe, expect, it } from "vitest";
import { scaleWorld } from "../../domain/src/test-support/scale-world";
import { exportBackup, importBackup, restoreBackup } from "./backup";
import { foodFromData, movementFromData, planItemFromData, recipeFromData } from "./domain-records";
import { ingestRemote } from "./ingest";
import { planLegacyImport } from "./legacy-import";
import { createMemoryStore } from "./memory-store";
import type { StoredRecord } from "./record";
import type { LocalStore } from "./store";
import { makeContext, NOW, uuid } from "./test-support/fixtures";
import { scaleLegacyBackup, scaleRecords } from "./test-support/scale-records";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
import { mealLogFromData, weighInFromData } from "./training-records";

/**
 * Scale tests for the data layer: five years of synthetic use stored as records (about 33 000 rows).
 * Limits are wide (about ten times a laptop) so a slow CI machine cannot make them flaky; the counts of store calls
 * are exact and catch any per-row round trip.
 */

const world = scaleWorld();
const records = scaleRecords(world, NOW - 60_000);
const schemas = ALL_DOMAIN_COLLECTION_SCHEMAS;

const stopwatch = async <T>(work: () => Promise<T>): Promise<{ value: T; ms: number }> => {
  const before = performance.now();
  const value = await work();
  return { value, ms: performance.now() - before };
};

/** A store that counts how many times each method is called. */
function counted(store: LocalStore): { store: LocalStore; calls: Map<string, number> } {
  const calls = new Map<string, number>();
  const wrapped = new Proxy(store, {
    get(target, key, receiver) {
      const member = Reflect.get(target, key, receiver) as unknown;
      if (typeof member !== "function" || typeof key !== "string") return member;
      return (...args: unknown[]) => {
        calls.set(key, (calls.get(key) ?? 0) + 1);
        return (member as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  return { store: wrapped, calls };
}

async function filled(): Promise<LocalStore> {
  const store = createMemoryStore();
  await ingestRemote(makeContext(store, { schemas }), records, 1);
  return store;
}

describe("the synthetic records", () => {
  it("are about 33 000 valid rows of six collections", () => {
    expect(records).toHaveLength(2000 + 400 + 9000 + 15_000 + 5000 + 1800);
    expect(new Set(records.map((r) => r.collection)).size).toBe(6);
  });
});

describe("ingestRemote at scale", () => {
  const page: readonly unknown[] = [
    ...records.filter((r) => r.collection === "stock_movements").slice(0, 4990),
    ...Array.from({ length: 10 }, (_, i): unknown => ({ collection: "stock_movements", id: uuid(900 + i), data: { nonsense: true }, hlc: `${NOW}`, deleted: false })),
  ];

  it("applies 5 000 rows with one call to the store, quarantines the invalid ones in another", async () => {
    const { store, calls } = counted(createMemoryStore());
    const run = await stopwatch(() => ingestRemote(makeContext(store, { schemas }), page, 5000));
    expect(run.value).toEqual({ ok: true, value: { applied: 4990, ignored: 0, quarantined: 10 } });
    expect(calls.get("applyRemote")).toBe(1);
    expect(calls.get("quarantine")).toBe(1);
    expect(run.ms).toBeLessThan(2000);
  });

  it("is idempotent at scale: the same page again applies nothing", async () => {
    const ctx = makeContext(createMemoryStore(), { schemas });
    await ingestRemote(ctx, page, 5000);
    const again = await stopwatch(() => ingestRemote(ctx, page, 5000));
    expect(again.value).toEqual({ ok: true, value: { applied: 0, ignored: 4990, quarantined: 10 } });
    expect(again.ms).toBeLessThan(2000);
  });
});

describe("backup at scale", () => {
  it("exports every row, restores them into an empty store, and a second export is the same archive", async () => {
    const ctx = makeContext(await filled(), { schemas });
    const exported = await stopwatch(() => exportBackup(ctx));
    expect(exported.ms).toBeLessThan(5000);

    const other = makeContext(createMemoryStore(), { schemas });
    const restored = await stopwatch(() => restoreBackup(other, exported.value));
    expect(restored.value).toMatchObject({ ok: true, value: { restored: records.length, quarantined: 0 } });
    expect(restored.ms).toBeLessThan(6000);
    const expected: readonly StoredRecord[] = await ctx.store.allRecords();
    expect(await other.store.allRecords()).toEqual(expected);
    expect(await other.store.outbox()).toHaveLength(records.length);
  });

  it("importing the same archive again writes nothing: every row is already as new", async () => {
    const ctx = makeContext(await filled(), { schemas });
    const text = await exportBackup(ctx);
    const again = await stopwatch(() => importBackup(ctx, text));
    expect(again.value).toMatchObject({ ok: true, value: { written: 0, stale: records.length, quarantined: 0 } });
    expect(again.ms).toBeLessThan(6000);
  });
});

describe("loading the world at start", () => {
  it("lists and reads back six collections (35 000 rows) in a few hundred milliseconds", async () => {
    const store = await filled();
    const run = await stopwatch(async () => {
      let read = 0;
      for (const [collection, fromData] of [
        ["foods", foodFromData],
        ["recipes", recipeFromData],
        ["plan_items", planItemFromData],
        ["stock_movements", movementFromData],
        ["meal_log", mealLogFromData],
        ["weigh_ins", weighInFromData],
      ] as const) {
        for (const row of await store.list(collection)) {
          const made = fromData(row.data);
          if (!made.ok) throw new Error(`${collection}/${row.id}: ${made.error}`);
          read += 1;
        }
      }
      return read;
    });
    expect(run.value).toBe(records.length);
    expect(run.ms).toBeLessThan(3000);
  });
});

describe("planLegacyImport at scale", () => {
  it("plans a five-year legacy backup (2 000 foods, 400 recipes, 1 800 days of plan and weights)", async () => {
    const backup = scaleLegacyBackup();
    const run = await stopwatch(() => Promise.resolve(planLegacyImport(backup)));
    if (!run.value.ok) throw new Error(run.value.error.reason);
    expect(run.value.value.counts.foods).toBe(2000);
    expect(run.value.value.counts.recipes).toBe(400);
    expect(run.value.value.counts.weigh_ins).toBe(1800);
    expect(run.value.value.counts.plan_items).toBeGreaterThan(8000);
    expect(run.ms).toBeLessThan(7000);
  });

  it("is the same plan every time", () => {
    const a = planLegacyImport(scaleLegacyBackup({ foods: 60, recipes: 10, days: 40 }));
    const b = planLegacyImport(scaleLegacyBackup({ foods: 60, recipes: 10, days: 40 }));
    expect(a).toEqual(b);
  });
});
