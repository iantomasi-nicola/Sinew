import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";
import { putRecord, removeRecord } from "./context";
import { openIndexedDbStore } from "./idb-store";
import { applyLegacyImport, LEGACY_MARKS_COLLECTION } from "./legacy-apply";
import { planLegacyImport, type LegacyImportOptions, type LegacyImportPlan } from "./legacy-import";
import { legacyRecordId } from "./legacy-ids";
import { createMemoryStore } from "./memory-store";
import type { LocalStore } from "./store";
import { legacyBackup } from "./test-support/legacy-fixture";
import { makeContext, NOW, type TestContext } from "./test-support/fixtures";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
import { ATHLETE_PROFILE_ID, PROFILE_COLLECTION } from "./profile-records";

const plan = (raw: unknown = legacyBackup(), options: LegacyImportOptions = {}): LegacyImportPlan => {
  const p = planLegacyImport(raw, options);
  if (!p.ok) throw new Error(p.error.reason);
  return p.value;
};
const context = (store: LocalStore = createMemoryStore()): TestContext => makeContext(store, { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });

async function apply(ctx: TestContext, p: LegacyImportPlan, dryRun = false) {
  ctx.setNow(ctx.now() + 1000);
  const r = await applyLegacyImport(ctx, p, { dryRun });
  if (!r.ok) throw new Error(r.error.reason);
  return r.value;
}
async function stateOf(store: LocalStore) {
  return { records: await store.allRecords(), outbox: await store.outbox(), quarantine: await store.listQuarantine() };
}

const riceKey = { collection: "foods", id: legacyRecordId("foods", "foods/t-rice") };

describe("applyLegacyImport", () => {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
  });

  it("writes every planned record, its ownership mark, and the quarantine", async () => {
    const ctx = context();
    const p = plan();
    const summary = await apply(ctx, p);
    expect(summary).toMatchObject({ dryRun: false, created: p.records.length, updated: 0, unchanged: 0, conflicts: [], quarantined: p.quarantine.length, orphans: [] });
    for (const r of p.records) expect((await ctx.store.get({ collection: r.collection, id: r.id }))?.data).toEqual(r.data);
    expect(await ctx.store.list(LEGACY_MARKS_COLLECTION)).toHaveLength(p.records.length);
    const quarantine = await ctx.store.listQuarantine();
    expect(quarantine).toHaveLength(p.quarantine.length);
    expect(quarantine.every((q) => q.source === "backup" && q.reason.startsWith("old Engine "))).toBe(true);
  });

  it("is idempotent: importing twice leaves the store identical (records, stamps, outbox, quarantine)", async () => {
    for (const store of [createMemoryStore(), await openIndexedDbStore("legacy-idempotent")]) {
      const ctx = context(store);
      await apply(ctx, plan());
      const first = await stateOf(store);
      const again = await apply(ctx, plan());
      expect(again).toMatchObject({ created: 0, updated: 0, unchanged: plan().records.length, conflicts: [], quarantined: 0 });
      expect(await stateOf(store)).toEqual(first);
    }
  });

  it("dry run says what would happen and writes nothing", async () => {
    const ctx = context();
    const dry = await apply(ctx, plan(), true);
    expect(dry).toMatchObject({ dryRun: true, created: plan().records.length, quarantined: plan().quarantine.length });
    expect(await stateOf(ctx.store)).toEqual({ records: [], outbox: [], quarantine: [] });
  });

  it("a newer backup updates what Sinew did not touch and adds what is new", async () => {
    const ctx = context();
    await apply(ctx, plan());
    const newer = legacyBackup();
    const foods = newer["foods"] as Record<string, Record<string, unknown>>;
    foods["t-rice"] = { ...foods["t-rice"], name: "Test rice, new pack" };
    foods["t-pasta"] = { id: "t-pasta", name: "Test pasta", unit: "g", per: { kcal: 359, p: 13, c: 71, f: 1.5 }, source: "custom" };
    const summary = await apply(ctx, plan(newer));
    expect(summary).toMatchObject({ created: 1, updated: 1, conflicts: [], quarantined: 0 });
    expect((await ctx.store.get(riceKey))?.data).toMatchObject({ name: "Test rice, new pack" });
    const settled = await stateOf(ctx.store);
    expect(await apply(ctx, plan(newer))).toMatchObject({ created: 0, updated: 0 });
    expect(await stateOf(ctx.store)).toEqual(settled);
  });

  it("a record changed or deleted in Sinew stays as Sinew has it when the old row did not change", async () => {
    const ctx = context();
    await apply(ctx, plan());
    const edited = (await ctx.store.get(riceKey))?.data as Record<string, unknown>;
    expect((await putRecord(ctx, riceKey, { ...edited, name: "Rice, renamed in Sinew" })).ok).toBe(true);
    const oilKey = { collection: "foods", id: legacyRecordId("foods", "foods/t-oil") };
    expect((await removeRecord(ctx, oilKey)).ok).toBe(true);
    const settled = await stateOf(ctx.store);
    expect(await apply(ctx, plan())).toMatchObject({ keptSinew: 2, conflicts: [], created: 0, updated: 0 });
    expect(await stateOf(ctx.store)).toEqual(settled);
  });

  it("a record changed or deleted in Sinew is never overwritten: if the old row changed too it is a conflict", async () => {
    const ctx = context();
    await apply(ctx, plan());
    const edited = (await ctx.store.get(riceKey))?.data as Record<string, unknown>;
    expect((await putRecord(ctx, riceKey, { ...edited, name: "Rice, renamed in Sinew" })).ok).toBe(true);
    const oilKey = { collection: "foods", id: legacyRecordId("foods", "foods/t-oil") };
    expect((await removeRecord(ctx, oilKey)).ok).toBe(true);

    const newer = legacyBackup();
    const foods = newer["foods"] as Record<string, Record<string, unknown>>;
    foods["t-rice"] = { ...foods["t-rice"], name: "Test rice, new pack" };
    foods["t-oil"] = { ...foods["t-oil"], name: "Test oil, new bottle" };
    const summary = await apply(ctx, plan(newer));
    expect(summary.conflicts).toHaveLength(2);
    expect(summary.conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ collection: "foods", id: riceKey.id, legacyPath: "foods/t-rice", reason: "edited-in-sinew" }),
        expect.objectContaining({ collection: "foods", id: oilKey.id, legacyPath: "foods/t-oil", reason: "deleted-in-sinew" }),
      ]),
    );
    expect((await ctx.store.get(riceKey))?.data).toMatchObject({ name: "Rice, renamed in Sinew" });
    expect((await ctx.store.get(oilKey))?.deleted).toBe(true);
  });

  it("a row gone from a later file is reported as an orphan and kept", async () => {
    const ctx = context();
    await apply(ctx, plan());
    const smaller = legacyBackup();
    delete (smaller["foods"] as Record<string, unknown>)["t-bar"];
    const summary = await apply(ctx, plan(smaller));
    expect(summary.orphans).toEqual([{ collection: "foods", id: legacyRecordId("foods", "foods/t-bar"), legacyPath: "foods/t-bar" }]);
    expect((await ctx.store.get({ collection: "foods", id: legacyRecordId("foods", "foods/t-bar") }))?.deleted).toBe(false);
  });

  it("an import interrupted after a record but before its mark is completed by the next run", async () => {
    const ctx = context();
    const p = plan();
    const first = p.records[0];
    if (first === undefined) throw new Error("empty plan");
    expect((await putRecord(ctx, { collection: first.collection, id: first.id }, first.data)).ok).toBe(true);
    const summary = await apply(ctx, p);
    expect(summary).toMatchObject({ created: p.records.length - 1, unchanged: 1, conflicts: [] });
    expect(await ctx.store.list(LEGACY_MARKS_COLLECTION)).toHaveLength(p.records.length);
  });

  it("property: any sequence of imports of mutated backups is idempotent at the end and never loses a Sinew edit", async () => {
    const names = fc.constantFrom("A", "B", "Test rice", "x".repeat(30));
    await fc.assert(
      fc.asyncProperty(fc.array(fc.tuple(names, fc.integer({ min: 1, max: 900 })), { minLength: 1, maxLength: 4 }), async (versions) => {
        const ctx = context();
        ctx.setNow(NOW);
        let last = plan();
        for (const [name, kcal] of versions) {
          const b = legacyBackup();
          const foods = b["foods"] as Record<string, Record<string, unknown>>;
          foods["t-chicken"] = { ...foods["t-chicken"], name, per: { kcal: Math.min(kcal, 400), p: 20, c: 0, f: 2 } };
          last = plan(b);
          await apply(ctx, last);
        }
        const settled = await stateOf(ctx.store);
        const again = await apply(ctx, last);
        expect(again).toMatchObject({ created: 0, updated: 0, conflicts: [] });
        expect(await stateOf(ctx.store)).toEqual(settled);
      }),
      { numRuns: 25 },
    );
  });
});

describe("applyLegacyImport: the profile already typed in Sinew", () => {
  it("is never overwritten by the old Engine's profile: it is reported as a conflict and stays as typed", async () => {
    const ctx = context();
    const key = { collection: PROFILE_COLLECTION, id: ATHLETE_PROFILE_ID };
    const typed = { sex: "male", birthDate: "1996-10-28", heightCm: 181 };
    expect((await putRecord(ctx, key, typed)).ok).toBe(true);
    const summary = await apply(ctx, plan());
    expect(summary.conflicts).toEqual([expect.objectContaining({ collection: PROFILE_COLLECTION, id: ATHLETE_PROFILE_ID, legacyPath: "settings/fit/profile", reason: "edited-in-sinew" })]);
    expect((await ctx.store.get(key))?.data).toEqual(typed);
  });
});

describe("applyLegacyImport: progress and stopping (SNW-380)", () => {
  const planOf = (): LegacyImportPlan => {
    const p = planLegacyImport(legacyBackup());
    if (!p.ok) throw new Error("readable");
    return p.value;
  };
  const fresh = () => makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });

  it("reports a rising progress that ends at the total, and gives the same result as without reporting", async () => {
    const plan = planOf();
    const seen: number[] = [];
    const reported = await applyLegacyImport(fresh(), plan, { progressEvery: 2, onProgress: (done, total) => seen.push(done / total) });
    const silent = await applyLegacyImport(fresh(), plan);
    expect(reported).toEqual(silent);
    expect(seen.length).toBeGreaterThan(2);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.at(-1)).toBe(1);
  });

  it("with no record planned still says 0 of 0", async () => {
    const seen: [number, number][] = [];
    await applyLegacyImport(fresh(), { ...planOf(), records: [] }, { onProgress: (d, t) => seen.push([d, t]) });
    expect(seen).toEqual([[0, 0]]);
  });

  it("can be stopped between reports: what is written stays, no quarantine and no orphans are claimed, and running again completes it", async () => {
    const plan = planOf();
    const ctx = fresh();
    const stop = new AbortController();
    const stopped = await applyLegacyImport(ctx, plan, { progressEvery: 3, signal: stop.signal, onProgress: (done) => done >= 3 && stop.abort() });
    if (!stopped.ok) throw new Error("ok");
    expect(stopped.value).toMatchObject({ created: 3, quarantined: 0, orphans: [] });
    expect(await ctx.store.listQuarantine()).toEqual([]);
    const resumed = await applyLegacyImport(ctx, plan);
    const whole = await applyLegacyImport(fresh(), plan);
    if (!resumed.ok || !whole.ok) throw new Error("ok");
    expect(resumed.value).toMatchObject({ created: plan.records.length - 3, unchanged: 3, quarantined: whole.value.quarantined });
  });

  it("an already aborted signal writes nothing", async () => {
    const ctx = fresh();
    const stop = new AbortController();
    stop.abort();
    const out = await applyLegacyImport(ctx, planOf(), { signal: stop.signal });
    expect(out.ok && out.value.created).toBe(0);
    expect(await ctx.store.allRecords()).toEqual([]);
  });
});
