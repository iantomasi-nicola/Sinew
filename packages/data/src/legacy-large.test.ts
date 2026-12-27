import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyLegacyImport } from "./legacy-apply";
import { planLegacyImport, type LegacyImportPlan } from "./legacy-import";
import { captureLegacyPreImage, undoLegacyImport } from "./legacy-undo";
import { createMemoryStore } from "./memory-store";
import { validateRecord } from "./record";
import { makeContext, stamp } from "./test-support/fixtures";
import { legacyLargeBackup, legacyOldFormat } from "./test-support/legacy-large-fixture";
import { FAKE_KEY } from "./test-support/legacy-fixture";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";

/** A used two-year file: planned once and shared by the tests that only read it. */
const large = legacyLargeBackup();
const t0 = performance.now();
const planned = planLegacyImport(large.backup);
const planMs = performance.now() - t0;
if (!planned.ok) throw new Error(planned.error.reason);
const big: LegacyImportPlan = planned.value;

describe("the large synthetic file (two years)", () => {
  it("is planned in a reasonable time and memory, with thousands of records and no page-white failure", () => {
    expect(big.records.length).toBeGreaterThan(8000);
    expect(planMs).toBeLessThan(20_000);
    const proc = (globalThis as { process?: { memoryUsage(): { heapUsed: number } } }).process;
    if (proc !== undefined) expect(proc.memoryUsage().heapUsed).toBeLessThan(1.5 * 1024 ** 3);
    expect(JSON.stringify(big)).not.toContain(FAKE_KEY);
  });

  it("every planned record is valid for the store and ids are unique", () => {
    const keys = new Set<string>();
    for (const r of big.records) {
      const ok = validateRecord({ collection: r.collection, id: r.id, data: r.data, hlc: stamp(1), deleted: false }, ALL_DOMAIN_COLLECTION_SCHEMAS);
      expect(ok.ok, `${r.collection} ${r.legacyPath}`).toBe(true);
      keys.add(`${r.collection}/${r.id}`);
    }
    expect(keys.size).toBe(big.records.length);
  });

  it("no silent loss: every injected defect is in the quarantine with a readable reason, and every row is accounted for", () => {
    const reason = (path: string): string | undefined => big.quarantine.find((q) => q.path === path)?.reason;
    for (const id of large.truth.brokenFoods) expect(reason(`foods/${id}`), id).toMatch(/\S/);
    for (const id of large.truth.brokenRecipes) expect(reason(`recipes/${id}`), id).toMatch(/\S/);
    for (const key of large.truth.invalidDayKeys) expect(reason(`days/${key}`), key).toMatch(/calendar day|valid/);
    // Every quarantine entry names its row, says why in words, and keeps the original payload.
    for (const q of big.quarantine) {
      expect(q.path.length).toBeGreaterThan(0);
      expect(q.reason.length).toBeGreaterThan(8);
      expect(q.payload).not.toBeUndefined();
    }
    // The parity checks that count «imported + quarantined (+ skipped)» all close: nothing is neither.
    const open = big.parity.filter((c) => c.name.includes("= ") && c.name.includes("quarantined") && !c.matches);
    expect(open.map((c) => c.name)).toEqual([]);
    // Dangling plan items (food not in the file) are quarantined, one entry each.
    const dangling = big.quarantine.filter((q) => /^days\//.test(q.path) && /is not in the file/.test(q.reason)).length;
    expect(dangling).toBeGreaterThanOrEqual(large.truth.danglingItems);
  });

  it("null stays unknown and a typed 0 stays 0; every day with steps becomes a daily_steps record (none left in quarantine, none lost)", () => {
    const steps = big.records.filter((r) => r.collection === "daily_steps");
    expect(steps.length).toBe(large.truth.stepsDays);
    expect(steps.reduce((a, r) => a + (r.data as { steps: number }).steps, 0)).toBe(large.truth.stepsTotal);
    expect(big.quarantine.some((q) => q.path.endsWith("#steps"))).toBe(false);
  });

  it("is deterministic: the same file gives the same plan, and a file exported far east of Greenwich uses the local export day", () => {
    const again = planLegacyImport(legacyLargeBackup().backup);
    expect(again.ok && again.value.records.length).toBe(big.records.length);
    expect(again.ok && JSON.stringify(again.value.counts)).toBe(JSON.stringify(big.counts));
    const stock = big.records.find((r) => r.collection === "stock_movements");
    expect((stock?.data as { day: string }).day).toBe("2026-11-01");
  });

  it("applies in a reasonable time, and importing twice does not duplicate anything (idempotence)", async () => {
    const ctx = makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    const t = performance.now();
    const first = await applyLegacyImport(ctx, big);
    const ms = performance.now() - t;
    if (!first.ok) throw new Error(first.error.reason);
    expect(first.value.created).toBe(big.records.length);
    expect(ms).toBeLessThan(60_000);
    const before = (await ctx.store.allRecords()).length;
    const quarantineBefore = (await ctx.store.listQuarantine()).length;
    ctx.setNow(ctx.now() + 1000);
    const second = await applyLegacyImport(ctx, big);
    if (!second.ok) throw new Error(second.error.reason);
    expect(second.value).toMatchObject({ created: 0, updated: 0, unchanged: big.records.length, quarantined: 0, conflicts: [] });
    expect((await ctx.store.allRecords()).length).toBe(before);
    expect((await ctx.store.listQuarantine()).length).toBe(quarantineBefore);
    // The preview is a dry run: it counts and writes nothing.
    const dry = await applyLegacyImport(makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS }), big, { dryRun: true });
    expect(dry.ok && dry.value.created).toBe(big.records.length);
  }, 120_000);

  it("is undone completely, even at this size", async () => {
    const ctx = makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    const pre = await captureLegacyPreImage(ctx, big);
    await applyLegacyImport(ctx, big);
    ctx.setNow(ctx.now() + 1000);
    const undone = await undoLegacyImport(ctx, pre);
    expect(undone.ok && undone.value.removed).toBe(big.records.length);
    expect((await ctx.store.allRecords()).filter((r) => !r.deleted)).toEqual([]);
    expect(await ctx.store.listQuarantine()).toEqual([]);
  }, 120_000);

  it("reads the older formats (version 1 and 2, app «Fuel») without a failure and without parts that did not exist", () => {
    for (const version of [1, 2] as const) {
      const p = planLegacyImport(legacyOldFormat(version));
      expect(p.ok, `v${version}`).toBe(true);
      expect(p.ok && p.value.records.length).toBeGreaterThan(100);
    }
  });
});

describe("fuzz on the large file", () => {
  const small = legacyLargeBackup({ days: 40 }).backup;
  const hostile = fc.oneof(fc.anything(), fc.constantFrom(null, undefined, "", "NaN", 1e308, -1e308, -0, [], {}, "x".repeat(3000)), fc.integer(), fc.double());
  function mutate(node: unknown, path: readonly number[], value: unknown): unknown {
    if (path.length === 0 || typeof node !== "object" || node === null) return value;
    const keys = Object.keys(node);
    if (keys.length === 0) return value;
    const key = keys[(path[0] ?? 0) % keys.length] as string;
    const copy: Record<string, unknown> = Array.isArray(node) ? ([...node] as unknown as Record<string, unknown>) : { ...(node as Record<string, unknown>) };
    copy[key] = mutate((node as Record<string, unknown>)[key], path.slice(1), value);
    return copy;
  }

  it("any damage to any row gives a plan (never a throw), only valid records, a reason for every quarantined row, and the same plan twice", () => {
    fc.assert(
      fc.property(fc.array(fc.nat(), { minLength: 1, maxLength: 8 }), hostile, (path, value) => {
        const input = mutate(small, path, value);
        const first = planLegacyImport(input);
        if (!first.ok) {
          expect(first.error.reason.length).toBeGreaterThan(0);
          return;
        }
        for (const r of first.value.records) {
          expect(validateRecord({ collection: r.collection, id: r.id, data: r.data, hlc: stamp(1), deleted: false }, ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
        }
        for (const q of first.value.quarantine) expect(q.reason.length).toBeGreaterThan(0);
        expect(JSON.stringify(first.value)).not.toContain(FAKE_KEY);
        expect(planLegacyImport(input)).toEqual(first);
      }),
      { numRuns: 120 },
    );
  }, 120_000);

  it("a truncated or garbled file text is refused with a reason and nothing is planned", () => {
    const text = JSON.stringify(small);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: text.length - 2 }), (cut) => {
        const r = planLegacyImport(text.slice(0, cut));
        expect(r.ok).toBe(false);
        expect(!r.ok && r.error.reason.length).toBeGreaterThan(0);
      }),
      { numRuns: 60 },
    );
  });

  it("an import interrupted at any point and run again ends in the same state as a clean run", async () => {
    const p = planLegacyImport(small);
    if (!p.ok) throw new Error(p.error.reason);
    const clean = makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    await applyLegacyImport(clean, p.value);
    const expected = new Map((await clean.store.allRecords()).map((r) => [`${r.collection}/${r.id}`, JSON.stringify(r.data)]));
    for (const cut of [1, Math.floor(p.value.records.length / 2), p.value.records.length - 1]) {
      const ctx = makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
      await applyLegacyImport(ctx, { ...p.value, records: p.value.records.slice(0, cut), quarantine: [] });
      ctx.setNow(ctx.now() + 1000);
      await applyLegacyImport(ctx, p.value);
      const got = new Map((await ctx.store.allRecords()).map((r) => [`${r.collection}/${r.id}`, JSON.stringify(r.data)]));
      expect(got).toEqual(expected);
    }
  }, 120_000);
});
