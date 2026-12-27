import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { putRecord, removeRecord } from "./context";
import { applyLegacyImport, LEGACY_MARKS_COLLECTION, type LegacyApplySummary } from "./legacy-apply";
import { legacyRecordId } from "./legacy-ids";
import { planLegacyImport, type LegacyImportOptions, type LegacyImportPlan } from "./legacy-import";
import { BOTH_COLLECTIONS, classifyQuarantine, differences, downloadTextOf, fillGaps, ignoreQuarantineRow, redactForDownload, resolveConflict, type LegacyQuarantineConflict, type LegacyQuarantineRow } from "./legacy-resolve";
import { createMemoryStore } from "./memory-store";
import { NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID } from "./nutrition-targets-records";
import { FAKE_KEY, legacyBackup } from "./test-support/legacy-fixture";
import { makeContext, type TestContext } from "./test-support/fixtures";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";

const plan = (raw: unknown = legacyBackup(), options: LegacyImportOptions = {}): LegacyImportPlan => {
  const p = planLegacyImport(raw, options);
  if (!p.ok) throw new Error(p.error.reason);
  return p.value;
};
const context = (): TestContext => makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
async function apply(ctx: TestContext, p: LegacyImportPlan): Promise<LegacyApplySummary> {
  ctx.setNow(ctx.now() + 1000);
  const r = await applyLegacyImport(ctx, p);
  if (!r.ok) throw new Error(r.error.reason);
  return r.value;
}
const riceKey = { collection: "foods", id: legacyRecordId("foods", "foods/t-rice") };

/** The synthetic backup in which the old row of the rice changed (the old Engine edited it), and Sinew edited it too. */
async function conflictOnRice(): Promise<{ ctx: TestContext; item: LegacyQuarantineConflict; changed: LegacyImportPlan; mine: unknown }> {
  const ctx = context();
  await apply(ctx, plan());
  const stored = await ctx.store.get(riceKey);
  const mine = { ...(stored?.data as Record<string, unknown>), name: "My rice" };
  await putRecord(ctx, riceKey, mine as never);
  const edited = legacyBackup();
  const foods = edited["foods"] as Record<string, { name: string }>;
  const rice = foods["t-rice"];
  if (rice !== undefined) rice.name = "Engine rice";
  const changed = plan(edited);
  const summary = await apply(ctx, changed);
  expect(summary.conflicts.map((c) => c.id)).toEqual([riceKey.id]);
  const item = (await ctx.store.listQuarantine()).map(classifyQuarantine).find((i): i is LegacyQuarantineConflict => i?.kind === "conflict");
  if (item === undefined) throw new Error("the conflict was not kept in the quarantine");
  return { ctx, item, changed, mine };
}

describe("conflicts are kept, then decided", () => {
  it("a conflict leaves Sinew's record alone and keeps the old row's version in the quarantine, once", async () => {
    const { ctx, item, mine } = await conflictOnRice();
    expect((await ctx.store.get(riceKey))?.data).toEqual(mine);
    expect(item.conflict).toMatchObject({ collection: "foods", id: riceKey.id, reason: "edited-in-sinew" });
    expect((item.conflict.incoming as Record<string, unknown>)["name"]).toBe("Engine rice");
    const again = await apply(ctx, plan(editedName()));
    expect(again.conflicts).toHaveLength(1);
    expect((await ctx.store.listQuarantine()).filter((q) => q.code === "import-conflict")).toHaveLength(1);
  });

  it("mine: nothing changes in the record, the entry leaves, and the next import is not a conflict again", async () => {
    const { ctx, item, mine, changed } = await conflictOnRice();
    expect((await resolveConflict(ctx, item, "mine")).ok).toBe(true);
    expect((await ctx.store.get(riceKey))?.data).toEqual(mine);
    expect((await ctx.store.listQuarantine()).some((q) => q.code === "import-conflict")).toBe(false);
    const next = await apply(ctx, changed);
    expect(next.conflicts).toEqual([]);
    expect(next.keptSinew).toBeGreaterThanOrEqual(1);
  });

  it("engine: the old row's version replaces the record, and the next import finds it unchanged", async () => {
    const { ctx, item, changed } = await conflictOnRice();
    expect((await resolveConflict(ctx, item, "engine")).ok).toBe(true);
    expect((await ctx.store.get(riceKey))?.data).toEqual(item.conflict.incoming);
    const next = await apply(ctx, changed);
    expect(next).toMatchObject({ conflicts: [], created: 0, updated: 0 });
  });

  it("both: Sinew's food stays and Engine's is added as «… (Engine)»; choosing again adds nothing", async () => {
    const { ctx, item } = await conflictOnRice();
    const before = (await ctx.store.allRecords()).filter((r) => r.collection === "foods" && !r.deleted).length;
    const first = await resolveConflict(ctx, item, "both");
    expect(first).toEqual({ ok: true, value: undefined });
    expect((await resolveConflict(ctx, item, "both")).ok).toBe(true);
    const foods = (await ctx.store.allRecords()).filter((r) => r.collection === "foods" && !r.deleted);
    expect(foods).toHaveLength(before + 1);
    expect(foods.map((f) => (f.data as Record<string, unknown>)["name"])).toEqual(expect.arrayContaining(["My rice", "Engine rice (Engine)"]));
  });

  it("both is refused for a record keyed by a day (it would double a weigh-in)", async () => {
    const { ctx, item } = await conflictOnRice();
    const weigh: LegacyQuarantineConflict = { ...item, conflict: { ...item.conflict, collection: "weigh_ins" } };
    expect(await resolveConflict(ctx, weigh, "both")).toEqual({ ok: false, error: { code: "both-not-allowed", collection: "weigh_ins" } });
    expect(BOTH_COLLECTIONS).toEqual(["foods", "recipes"]);
  });

  it("fill: Sinew's weigh-in keeps every value it has and takes only what it lacks from the old row (SNW-944); nothing to add is said, not written", async () => {
    const ctx = context();
    const base = plan();
    await apply(ctx, base);
    const weigh = base.records.find((r) => r.collection === "weigh_ins");
    if (weigh === undefined) throw new Error("fixture has a weigh-in");
    const key = { collection: "weigh_ins", id: weigh.id };
    const original = weigh.data as Record<string, unknown>;
    // Sinew: the weight was corrected by hand. Engine: the same day now also carries a note (and other values).
    await putRecord(ctx, key, { ...original, weightKg: 70.1 } as never);
    const incoming = { ...original, weightKg: 69.9, bodyFatPercent: 17.5, note: "from Engine" };
    const changed: LegacyImportPlan = { ...base, records: base.records.map((r) => (r === weigh ? { ...r, data: incoming as never } : r)) };
    expect((await apply(ctx, changed)).conflicts.map((c) => c.id)).toEqual([weigh.id]);
    const item = (await ctx.store.listQuarantine()).map(classifyQuarantine).find((i): i is LegacyQuarantineConflict => i?.kind === "conflict");
    if (item === undefined) throw new Error("conflict kept");
    const done = await resolveConflict(ctx, item, "fill");
    expect(done).toEqual({ ok: true, value: undefined });
    const now = (await ctx.store.get(key))?.data as Record<string, unknown>;
    expect(now["weightKg"]).toBe(70.1);
    expect(now["bodyFatPercent"]).toBe(original["bodyFatPercent"]); // a field both have is never changed
    expect(now["note"]).toBe("from Engine");
    expect(await apply(ctx, changed)).toMatchObject({ conflicts: [] });
  });

  it("fill with nothing to add, or on a deleted record, changes nothing and says so", async () => {
    expect(fillGaps({ a: 1 }, { a: 2 })).toBeNull();
    expect(fillGaps({ a: 1 }, { a: 2, b: 3 })).toEqual({ a: 1, b: 3 });
    expect(fillGaps(null, { a: 2 })).toBeNull();
    const { ctx, item } = await conflictOnRice();
    const same: LegacyQuarantineConflict = { ...item, conflict: { ...item.conflict, incoming: (await ctx.store.get(riceKey))?.data as never } };
    expect(await resolveConflict(ctx, same, "fill")).toEqual({ ok: false, error: { code: "nothing-to-fill" } });
  });

  it("a record deleted in Sinew is a conflict too; taking Engine's brings it back", async () => {
    const ctx = context();
    await apply(ctx, plan());
    await removeRecord(ctx, riceKey);
    const edited = legacyBackup();
    const rice = (edited["foods"] as Record<string, { name: string }>)["t-rice"];
    if (rice !== undefined) rice.name = "Engine rice";
    const summary = await apply(ctx, plan(edited));
    expect(summary.conflicts[0]?.reason).toBe("deleted-in-sinew");
    const item = (await ctx.store.listQuarantine()).map(classifyQuarantine).find((i): i is LegacyQuarantineConflict => i?.kind === "conflict");
    expect(item).toBeDefined();
    if (item === undefined) return;
    expect((await resolveConflict(ctx, item, "engine")).ok).toBe(true);
    expect((await ctx.store.get(riceKey))?.deleted).toBe(false);
  });

  it("the daily target is a conflict when the Meal Plan already wrote one, and it is decided like any other", async () => {
    const ctx = context();
    await putRecord(ctx, { collection: NUTRITION_TARGETS_COLLECTION, id: NUTRITION_TARGETS_ID }, { kcal: { max: 2000 } });
    const raw = { app: "Engine", version: 3, exported: "2026-10-05T08:00:00.000Z", settings: { types: [{ id: "rest", name: "Rest", p: 100, c: 200, f: 60 }] } };
    const summary = await apply(ctx, plan(raw, { targets: "week" }));
    expect(summary.conflicts.map((c) => c.collection)).toEqual(["nutrition_targets"]);
    const item = (await ctx.store.listQuarantine()).map(classifyQuarantine).find((i): i is LegacyQuarantineConflict => i?.kind === "conflict");
    if (item === undefined) throw new Error("no conflict");
    await resolveConflict(ctx, item, "engine");
    expect((await ctx.store.get({ collection: NUTRITION_TARGETS_COLLECTION, id: NUTRITION_TARGETS_ID }))?.data).toMatchObject({ kcal: { min: 1740, max: 1827 }, kcalSource: "declared" });
    // The record's legacy path is not the path of the settings group in the quarantine: importing again adds nothing and removes nothing.
    const held = (await ctx.store.listQuarantine()).length;
    expect(await apply(ctx, plan(raw, { targets: "week" }))).toMatchObject({ quarantined: 0, released: 0, conflicts: [] });
    expect(await ctx.store.listQuarantine()).toHaveLength(held);
  });

  it("differences lists only the fields that differ, with short texts", () => {
    expect(differences({ a: 1, b: "x", c: [1] }, { a: 1, b: "y", d: true })).toEqual([
      { field: "b", mine: "x", engine: "y" },
      { field: "c", mine: "[1]", engine: null },
      { field: "d", mine: null, engine: "true" },
    ]);
    expect(differences(null, { a: 1 })).toEqual([{ field: "a", mine: null, engine: "1" }]);
  });
});

const editedName = (): Record<string, unknown> => {
  const edited = legacyBackup();
  const rice = (edited["foods"] as Record<string, { name: string }>)["t-rice"];
  if (rice !== undefined) rice.name = "Engine rice";
  return edited;
};

describe("ignoring a quarantined row", () => {
  async function firstRow(ctx: TestContext): Promise<LegacyQuarantineRow> {
    const row = (await ctx.store.listQuarantine()).map(classifyQuarantine).find((i): i is LegacyQuarantineRow => i?.kind === "row");
    if (row === undefined) throw new Error("no row in the quarantine");
    return row;
  }

  it("classifies rows by path and reason, and leaves other quarantine entries alone", async () => {
    const ctx = context();
    await apply(ctx, plan());
    const row = await firstRow(ctx);
    expect(row.reason.length).toBeGreaterThan(0);
    expect(row.path).not.toContain(": ");
    expect(classifyQuarantine({ ...row.entry, source: "remote" })).toBeNull();
    expect(classifyQuarantine({ ...row.entry, code: "checksum-mismatch" })).toBeNull();
    expect(classifyQuarantine({ ...row.entry, code: "import-conflict", payload: { nope: true } })).toBeNull();
  });

  it("an ignored row leaves the list and does not come back with the same file, and it is not an orphan", async () => {
    const ctx = context();
    const p = plan();
    await apply(ctx, p);
    const row = await firstRow(ctx);
    const total = (await ctx.store.listQuarantine()).length;
    expect((await ignoreQuarantineRow(ctx, row)).ok).toBe(true);
    expect(await ctx.store.listQuarantine()).toHaveLength(total - 1);
    const again = await apply(ctx, p);
    expect(again).toMatchObject({ quarantined: 0, orphans: [], conflicts: [] });
    expect(await ctx.store.listQuarantine()).toHaveLength(total - 1);
    expect((await ctx.store.list(LEGACY_MARKS_COLLECTION)).length).toBeGreaterThan(p.records.length);
  });

  it("an ignored row whose old data changed comes back (the decision was about the old data)", async () => {
    const ctx = context();
    await apply(ctx, plan());
    const row = (await ctx.store.listQuarantine()).map(classifyQuarantine).find((i): i is LegacyQuarantineRow => i?.kind === "row" && i.path === "settings#other");
    if (row === undefined) throw new Error("no settings row");
    await ignoreQuarantineRow(ctx, row);
    const edited = legacyBackup();
    (edited["settings"] as Record<string, unknown>)["onboarded"] = false;
    expect((await apply(ctx, plan(edited))).quarantined).toBe(1);
  });

  it("a quarantined row that has become a record leaves the quarantine on the next import", async () => {
    const ctx = context();
    const p = plan();
    await apply(ctx, p);
    const record = p.records[0];
    if (record === undefined) throw new Error("no record");
    await ctx.store.quarantine([{ id: legacyQuarantineIdOf(record.legacyPath), source: "backup", code: "invalid-record", reason: `old Engine ${record.legacyPath}: old reason`, payload: {}, quarantinedAt: ctx.now() }]);
    const next = await apply(ctx, p);
    expect(next.released).toBe(1);
    expect((await ctx.store.listQuarantine()).some((q) => q.reason.includes(`${record.legacyPath}: old reason`))).toBe(false);
  });
});

import { quarantineId as legacyQuarantineIdOf } from "./legacy-apply";

describe("the download of one piece holds nothing sensitive", () => {
  it("replaces keys, tokens, passwords and images, and keeps ordinary data", () => {
    const out = redactForDownload({ name: "Rice", apiKey: FAKE_KEY, nested: { token: "t", Authorization: "Bearer x", list: [{ password: "p", note: "ok" }] }, photo: "data:image/webp;base64,AAAA", big: "x".repeat(5000), bind_key: "b", key: "k", monkey: "fine", n: 3 });
    expect(out).toEqual({ name: "Rice", apiKey: "[removed]", nested: { token: "[removed]", Authorization: "[removed]", list: [{ password: "[removed]", note: "ok" }] }, photo: "[image removed]", big: "[long text removed]", bind_key: "[removed]", key: "[removed]", monkey: "fine", n: 3 });
  });

  it("property: no value under a secret-looking name, no data URL and no long text survives, whatever the shape", () => {
    const secretName = fc.constantFrom("key", "apiKey", "api_key", "token", "secret", "password", "Authorization", "bindKey", "service_role");
    fc.assert(
      fc.property(secretName, fc.string({ minLength: 3, maxLength: 30 }), fc.integer({ min: 0, max: 5 }), (name, value, depth) => {
        let wrapped: unknown = { [name]: `S3CR3T${value}`, image: `data:image/png;base64,${value}` };
        for (let i = 0; i < depth; i++) wrapped = { inner: [wrapped] };
        const text = JSON.stringify(redactForDownload(wrapped));
        expect(text).not.toContain("S3CR3T");
        expect(text).not.toContain("data:image");
      }),
      { numRuns: 200 },
    );
    expect(() => redactForDownload(JSON.parse(`${"[".repeat(5000)}${"]".repeat(5000)}`))).not.toThrow();
  });

  it("the file of a row says what it is and why it waits; the one of a conflict holds Engine's version", async () => {
    const ctx = context();
    await apply(ctx, plan({ ...legacyBackup(), settings: { ...(legacyBackup()["settings"] as object), ai: { services: [{ key: FAKE_KEY }] } } }));
    const rows = (await ctx.store.listQuarantine()).map(classifyQuarantine).filter((i) => i !== null);
    for (const r of rows) {
      const text = downloadTextOf(r);
      expect(text).not.toContain(FAKE_KEY);
      expect(JSON.parse(text)).toMatchObject({ kind: "sinew-legacy-quarantine-row" });
    }
    const { item } = await conflictOnRice();
    expect(JSON.parse(downloadTextOf(item))).toMatchObject({ kind: "sinew-legacy-conflict", collection: "foods", engine: { name: "Engine rice" } });
  });
});
