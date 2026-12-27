import { describe, expect, it } from "vitest";
import { quarantineId } from "./legacy-apply";
import { legacyRecordId } from "./legacy-ids";
import { canRetryRow, retryQuarantineRow } from "./legacy-retry";
import { classifyQuarantine, type LegacyQuarantineRow } from "./legacy-resolve";
import { createMemoryStore } from "./memory-store";
import { makeContext } from "./test-support/fixtures";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
import type { QuarantineEntry } from "./store";

const ctxOf = () => makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
const good = { id: "t-oats", name: "Oats", unit: "g", per: { kcal: 370, p: 13, c: 60, f: 7 }, source: "custom" };

const rowOf = (path: string, payload: unknown, reason = "not accepted then"): LegacyQuarantineRow => {
  const entry: QuarantineEntry = { id: quarantineId(path), source: "backup", code: "invalid-record", reason: `old Engine ${path}: ${reason}`, payload: payload as never, quarantinedAt: 1 };
  const item = classifyQuarantine(entry);
  if (item === null || item.kind !== "row") throw new Error("not a row");
  return item;
};

describe("retry of one quarantined row, from the payload kept (no file read again)", () => {
  it("imports a row the importer accepts now, and the entry leaves the quarantine", async () => {
    const ctx = ctxOf();
    const row = rowOf("foods/t-oats", good);
    await ctx.store.quarantine([row.entry]);
    const out = await retryQuarantineRow(ctx, row);
    expect(out.ok && out.value.outcome).toBe("imported");
    expect((await ctx.store.get({ collection: "foods", id: legacyRecordId("foods", "foods/t-oats") }))?.deleted).toBe(false);
    expect((await ctx.store.listQuarantine()).some((q) => q.id === row.entry.id)).toBe(false);
  });

  it("a row that still cannot be read stays where it is, with the reason now", async () => {
    const ctx = ctxOf();
    const row = rowOf("foods/t-bad", { id: "t-bad", name: "Bad", unit: "g", per: { kcal: -5, p: 1, c: 1, f: 1 } });
    await ctx.store.quarantine([row.entry]);
    const out = await retryQuarantineRow(ctx, row);
    expect(out.ok && out.value.outcome).toBe("still-waiting");
    expect(out.ok && out.value.reason).not.toBe("");
    expect((await ctx.store.listQuarantine()).some((q) => q.id === row.entry.id)).toBe(true);
    expect(await ctx.store.list("foods")).toEqual([]);
  });

  it("is idempotent and never overwrites what was edited in Sinew", async () => {
    const ctx = ctxOf();
    const row = rowOf("foods/t-oats", good);
    await retryQuarantineRow(ctx, row);
    const key = { collection: "foods", id: legacyRecordId("foods", "foods/t-oats") };
    const stored = await ctx.store.get(key);
    const again = await retryQuarantineRow(ctx, row);
    expect(again.ok && again.value.outcome).toBe("imported");
    expect((await ctx.store.get(key))?.hlc).toBe(stored?.hlc);
  });

  it("only offers the retry for rows that can be rebuilt alone", () => {
    expect(canRetryRow(rowOf("foods/t-oats", good))).toBe(true);
    expect(canRetryRow(rowOf("body/w/2026-01-02", 80))).toBe(true);
    expect(canRetryRow(rowOf("body/m/2026-01-02#waist", 80))).toBe(true);
    expect(canRetryRow(rowOf("days/2026-10-03/meals/m1/0", {}))).toBe(false);
    expect(canRetryRow(rowOf("foods/aaaa~0123456789abcdef", good))).toBe(false);
  });
});
