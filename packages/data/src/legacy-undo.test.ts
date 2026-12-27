import { describe, expect, it } from "vitest";
import { putRecord, removeRecord } from "./context";
import { applyLegacyImport } from "./legacy-apply";
import { legacyRecordId } from "./legacy-ids";
import { planLegacyImport, type LegacyImportPlan } from "./legacy-import";
import { captureLegacyPreImage, clearLegacyPreImage, LEGACY_UNDO_COLLECTION_SCHEMAS, loadLegacyPreImage, saveLegacyPreImage, sealLegacyPreImage, undoLegacyImport } from "./legacy-undo";
import { LEGACY_UNDO_COLLECTION } from "./local-names";
import { createMemoryStore } from "./memory-store";
import { legacyBackup } from "./test-support/legacy-fixture";
import { makeContext, type TestContext } from "./test-support/fixtures";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
import type { LocalStore } from "./store";

const plan = (raw: unknown = legacyBackup()): LegacyImportPlan => {
  const p = planLegacyImport(raw);
  if (!p.ok) throw new Error(p.error.reason);
  return p.value;
};
const context = (): TestContext => makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
const step = (ctx: TestContext): void => ctx.setNow(ctx.now() + 1000);
async function apply(ctx: TestContext, p: LegacyImportPlan) {
  step(ctx);
  const r = await applyLegacyImport(ctx, p);
  if (!r.ok) throw new Error(r.error.reason);
  return r.value;
}
/** What a person sees: live records and the quarantine, without stamps (an undo writes newer stamps by design). */
async function visible(store: LocalStore) {
  const records = (await store.allRecords()).filter((r) => !r.deleted).map((r) => `${r.collection}/${r.id}/${JSON.stringify(r.data)}`).sort();
  const quarantine = (await store.listQuarantine()).map((q) => `${q.id}/${q.reason}`).sort();
  return { records, quarantine };
}

describe("undoLegacyImport", () => {
  it("after a first import, undo leaves the device as it was: no record, no mark, no quarantine; the deletions reach the outbox as tombstones", async () => {
    const ctx = context();
    const p = plan();
    const before = await visible(ctx.store);
    const pre = await captureLegacyPreImage(ctx, p);
    await apply(ctx, p);
    expect((await visible(ctx.store)).records.length).toBeGreaterThan(p.records.length);
    step(ctx);
    const undone = await undoLegacyImport(ctx, pre);
    if (!undone.ok) throw new Error(undone.error.reason);
    expect(undone.value).toMatchObject({ removed: p.records.length, restored: 0 });
    expect(await visible(ctx.store)).toEqual(before);
    const outbox = await ctx.store.outbox();
    expect(outbox.some((r) => r.deleted)).toBe(true);
  });

  it("brings back what the import overwrote: a record the old Engine changed is restored to the version Sinew had", async () => {
    const ctx = context();
    const first = plan();
    await apply(ctx, first);
    const key = { collection: "foods", id: legacyRecordId("foods", "foods/t-rice") };
    const original = (await ctx.store.get(key))?.data;
    const raw = legacyBackup() as { foods: Record<string, { per: { kcal: number } }> };
    raw.foods["t-rice"]!.per.kcal = 360;
    const second = plan(raw);
    const pre = await captureLegacyPreImage(ctx, second);
    const summary = await apply(ctx, second);
    expect(summary.updated).toBeGreaterThan(0);
    expect((await ctx.store.get(key))?.data).not.toEqual(original);
    step(ctx);
    const undone = await undoLegacyImport(ctx, pre);
    if (!undone.ok) throw new Error(undone.error.reason);
    expect(undone.value.restored).toBeGreaterThan(0);
    expect((await ctx.store.get(key))?.data).toEqual(original);
  });

  it("restores a quarantine entry the import released and a record the person had deleted", async () => {
    const ctx = context();
    const p = plan();
    await apply(ctx, p);
    const rice = { collection: "foods", id: legacyRecordId("foods", "foods/t-rice") };
    step(ctx);
    await removeRecord(ctx, rice);
    const pre = await captureLegacyPreImage(ctx, p);
    const before = await visible(ctx.store);
    await apply(ctx, p); // the deletion is kept as Sinew's (nothing changed in the old row)
    step(ctx);
    const undone = await undoLegacyImport(ctx, pre);
    expect(undone.ok).toBe(true);
    expect(await visible(ctx.store)).toEqual(before);
  });

  it("does not touch what the import never planned: a record the person added after the import stays", async () => {
    const ctx = context();
    const p = plan();
    const pre = await captureLegacyPreImage(ctx, p);
    await apply(ctx, p);
    step(ctx);
    const mine = { collection: "foods", id: "00000000-0000-4000-8000-0000000000aa" };
    const food = (await ctx.store.get({ collection: "foods", id: legacyRecordId("foods", "foods/t-rice") }))?.data as Record<string, unknown>;
    const written = await putRecord(ctx, mine, { ...food, id: mine.id, name: "Mine" });
    expect(written.ok).toBe(true);
    step(ctx);
    await undoLegacyImport(ctx, pre);
    expect((await ctx.store.get(mine))?.deleted).toBe(false);
  });

  it("importing again after an undo works like the first time (no false conflict on the removed records)", async () => {
    const ctx = context();
    const p = plan();
    const pre = await captureLegacyPreImage(ctx, p);
    await apply(ctx, p);
    step(ctx);
    await undoLegacyImport(ctx, pre);
    const again = await apply(ctx, p);
    expect(again.conflicts).toEqual([]);
    expect(again.created).toBe(p.records.length);
    expect(again.keptSinew).toBe(0);
  });

  it("an undo is itself idempotent: running it twice changes nothing the second time", async () => {
    const ctx = context();
    const p = plan();
    const pre = await captureLegacyPreImage(ctx, p);
    await apply(ctx, p);
    step(ctx);
    await undoLegacyImport(ctx, pre);
    const after = await visible(ctx.store);
    step(ctx);
    const second = await undoLegacyImport(ctx, pre);
    expect(second.ok && second.value).toMatchObject({ removed: 0, restored: 0 });
    expect(await visible(ctx.store)).toEqual(after);
  });
});

describe("the pre-image kept on the device", () => {
  const localContext = (): TestContext => makeContext(createMemoryStore({ localOnly: [LEGACY_UNDO_COLLECTION] }), { schemas: { ...ALL_DOMAIN_COLLECTION_SCHEMAS, ...LEGACY_UNDO_COLLECTION_SCHEMAS } });

  it("survives leaving the page: what is loaded back undoes the import as the in-memory one would", async () => {
    const ctx = localContext();
    const p = plan();
    const before = await visible(ctx.store);
    expect(await loadLegacyPreImage(ctx)).toBeNull();
    const pre = await captureLegacyPreImage(ctx, p);
    expect(await saveLegacyPreImage(ctx, pre, false)).toBe(true);
    await apply(ctx, p);
    expect(await saveLegacyPreImage(ctx, await sealLegacyPreImage(ctx, pre), true)).toBe(true);
    const saved = await loadLegacyPreImage(ctx);
    expect(saved?.sealed).toBe(true);
    step(ctx);
    const undone = await undoLegacyImport(ctx, (saved as NonNullable<typeof saved>).preImage);
    expect(undone.ok && undone.value.removed).toBe(p.records.length);
    expect(await visible(ctx.store)).toEqual(before);
    await clearLegacyPreImage(ctx);
    expect(await loadLegacyPreImage(ctx)).toBeNull();
  });

  it("never reaches the outbox, so it is not sent to the server", async () => {
    const ctx = localContext();
    await saveLegacyPreImage(ctx, await captureLegacyPreImage(ctx, plan()), false);
    expect((await ctx.store.outbox()).some((r) => r.collection === LEGACY_UNDO_COLLECTION)).toBe(false);
  });

  it("a record edited after the import keeps the newer data: the undo skips it and says how many", async () => {
    const ctx = localContext();
    const p = plan();
    const pre = await captureLegacyPreImage(ctx, p);
    await apply(ctx, p);
    const sealed = await sealLegacyPreImage(ctx, pre);
    step(ctx);
    const key = { collection: "foods", id: legacyRecordId("foods", "foods/t-rice") };
    const food = (await ctx.store.get(key))?.data as Record<string, unknown>;
    expect((await putRecord(ctx, key, { ...food, name: "Edited by me" })).ok).toBe(true);
    step(ctx);
    const undone = await undoLegacyImport(ctx, sealed);
    expect(undone.ok && undone.value.keptEdited).toBe(1);
    expect((await ctx.store.get(key))?.data).toMatchObject({ name: "Edited by me" });
    expect((await ctx.store.get(key))?.deleted).toBe(false);
  });
});
