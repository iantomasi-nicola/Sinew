import { LOCAL_ONLY_COLLECTIONS, applyLegacyImport, createMemoryStore, planLegacyImport, type LegacyImportPlan } from "@sinew/data";
import { describe, expect, it } from "vitest";
import { syntheticBackup } from "../../test-support/legacy-backup";
import { createTestRuntime } from "../../test-support/runtime";
import { applyInChunks } from "./apply";

const planOf = (): LegacyImportPlan => {
  const planned = planLegacyImport(syntheticBackup());
  if (!planned.ok) throw new Error("readable");
  return planned.value;
};

describe("applyInChunks", () => {
  it("gives the same totals and the same store as the one-shot import, and reports a rising progress", async () => {
    const plan = planOf();
    const oneShot = await createTestRuntime({ store: createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS }) });
    const direct = await applyLegacyImport(oneShot.runtime.data.ctx, plan);
    const chunked = await createTestRuntime({ store: createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS }) });
    const seen: number[] = [];
    const result = await applyInChunks(chunked.runtime.data.ctx, plan, { chunkSize: 2, onProgress: (done, total) => seen.push(done / total) });
    if (!direct.ok || !result.ok) throw new Error("both must succeed");
    expect(result.value).toEqual(direct.value);
    // 9 records planned by hand: 2 foods + 1 recipe + 4 plan items + 2 meal log + 1 movement + 1 weight + 1 goal = 12
    expect(plan.records.length).toBe(12);
    expect(seen.length).toBeGreaterThanOrEqual(5);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.at(-1)).toBe(1);
    const keys = async (t: typeof oneShot) => (await t.store.list("foods")).map((r) => r.id).sort();
    expect(await keys(chunked)).toEqual(await keys(oneShot));
    expect((await chunked.store.listQuarantine()).length).toBe((await oneShot.store.listQuarantine()).length);
  });

  it("is idempotent: the second run creates nothing and writes nothing new", async () => {
    const plan = planOf();
    const test = await createTestRuntime({ store: createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS }) });
    const first = await applyInChunks(test.runtime.data.ctx, plan, { chunkSize: 3 });
    const second = await applyInChunks(test.runtime.data.ctx, plan, { chunkSize: 3 });
    if (!first.ok || !second.ok) throw new Error("both must succeed");
    expect(first.value.created).toBe(12);
    expect(second.value).toMatchObject({ created: 0, updated: 0, unchanged: 12, quarantined: 0 });
  });

  it("does not call a record an orphan only because it sits in another chunk", async () => {
    const plan = planOf();
    const test = await createTestRuntime({ store: createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS }) });
    await applyInChunks(test.runtime.data.ctx, plan, { chunkSize: 2 });
    const again = await applyInChunks(test.runtime.data.ctx, plan, { chunkSize: 2 });
    if (!again.ok) throw new Error("must succeed");
    expect(again.value.orphans).toEqual([]);
    // A record that left the file IS an orphan, and it is kept.
    const smaller: LegacyImportPlan = { ...plan, records: plan.records.slice(1) };
    const dropped = plan.records[0];
    const third = await applyInChunks(test.runtime.data.ctx, smaller, { chunkSize: 2 });
    if (!third.ok || dropped === undefined) throw new Error("must succeed");
    expect(third.value.orphans.map((o) => o.id)).toEqual([dropped.id]);
    expect(await test.store.get({ collection: dropped.collection, id: dropped.id })).toBeDefined();
  });

  it("stops at the first failed write and says which collection, and a retry completes the import", async () => {
    const plan = planOf();
    const test = await createTestRuntime({ store: createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS }) });
    const bad: LegacyImportPlan = { ...plan, records: [...plan.records.slice(0, 4), { ...plan.records[4]!, data: { broken: true } }, ...plan.records.slice(5)] };
    const failed = await applyInChunks(test.runtime.data.ctx, bad, { chunkSize: 2 });
    expect(failed.ok).toBe(false);
    const retry = await applyInChunks(test.runtime.data.ctx, plan, { chunkSize: 2 });
    if (!retry.ok) throw new Error("retry must succeed");
    expect(retry.value.created + retry.value.unchanged).toBe(12);
  });

  it("with dryRun writes nothing", async () => {
    const test = await createTestRuntime({ store: createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS }) });
    const result = await applyInChunks(test.runtime.data.ctx, planOf(), { dryRun: true, chunkSize: 3 });
    if (!result.ok) throw new Error("ok");
    expect(result.value).toMatchObject({ dryRun: true, created: 12 });
    expect(await test.store.list("foods")).toEqual([]);
  });

  it("can be stopped between slices: what is written stays, no quarantine and no orphans are claimed, and running again gives the full result", async () => {
    const plan = planOf();
    const test = await createTestRuntime({ store: createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS }) });
    const controller = new AbortController();
    const stopped = await applyInChunks(test.runtime.data.ctx, plan, { chunkSize: 3, signal: controller.signal, onProgress: (done) => done >= 3 && controller.abort() });
    if (!stopped.ok) throw new Error("ok");
    expect(stopped.value).toMatchObject({ created: 3, quarantined: 0, orphans: [] });
    expect(await test.store.listQuarantine()).toEqual([]);
    const resumed = await applyInChunks(test.runtime.data.ctx, plan, { chunkSize: 3 });
    const whole = await createTestRuntime({ store: createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS }) });
    const direct = await applyInChunks(whole.runtime.data.ctx, plan, { chunkSize: 3 });
    if (!resumed.ok || !direct.ok) throw new Error("ok");
    expect(resumed.value).toMatchObject({ created: 9, unchanged: 3, quarantined: direct.value.quarantined });
    const ids = async (t: typeof whole) => (await t.store.list("plan_items")).map((r) => r.id).sort();
    expect(await ids(test)).toEqual(await ids(whole));
  });
});
