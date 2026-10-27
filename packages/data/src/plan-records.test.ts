import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createPlanItem, createQuantity, type PlanItem, type Unit } from "@sinew/domain";
import { DOMAIN_COLLECTION_SCHEMAS, planItemFromData, planItemToData } from "./domain-records";
import { validateRecord } from "./record";
import { stamp, uuid } from "./test-support/fixtures";

const q = (amount: number, unit: Unit) => {
  const m = createQuantity(amount, unit);
  if (!m.ok) throw new Error(m.error);
  return m.value;
};
const item = (patch: Partial<Parameters<typeof createPlanItem>[0]> = {}): PlanItem => {
  const m = createPlanItem({ id: uuid(1), day: "2026-10-28" as never, slot: "lunch", ref: { kind: "food", foodId: uuid(2), quantity: q(200, "g") }, ...patch });
  if (!m.ok) throw new Error(m.error);
  return m.value;
};

describe("plan items: round trip through createPlanItem", () => {
  it("food and recipe items, locked or not, come back equal after JSON", () => {
    const items = [
      item(),
      item({ locked: true }),
      item({ ref: { kind: "recipe", recipeId: uuid(3), servings: 1.5 } }),
    ];
    for (const i of items) expect(planItemFromData(JSON.parse(JSON.stringify(planItemToData(i))))).toEqual({ ok: true, value: i });
  });

  it("holds for generated items", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2000 }), fc.string({ minLength: 1, maxLength: 12 }).filter((s) => s.trim() !== ""), fc.double({ min: 0.001, max: 4000, noNaN: true }), (offset, slot, amount) => {
        const day = new Date(Date.UTC(2026, 0, 1) + offset * 86_400_000).toISOString().slice(0, 10);
        const i = item({ day: day as never, slot, ref: { kind: "food", foodId: uuid(9), quantity: q(amount, "g") } });
        expect(planItemFromData(JSON.parse(JSON.stringify(planItemToData(i))))).toEqual({ ok: true, value: i });
      }),
      { seed: 20261106, numRuns: 200 },
    );
  });
});

describe("plan items: hostile data is refused with one line", () => {
  const good = planItemToData(item()) as Record<string, unknown>;
  it.each([
    ["a day that does not exist", { day: "2026-02-30" }],
    ["an empty slot", { slot: "  " }],
    ["a food of zero quantity", { ref: { kind: "food", foodId: uuid(2), quantity: { amount: 0, unit: "g" } } }],
    ["a recipe of zero servings", { ref: { kind: "recipe", recipeId: uuid(3), servings: 0 } }],
    ["an unknown kind of reference", { ref: { kind: "drink", id: uuid(2) } }],
    ["an uppercase id", { id: uuid(255).toUpperCase() }],
    ["a locked flag that is not a boolean", { locked: "yes" }],
  ])("%s", (_l, patch) => {
    const read = planItemFromData({ ...good, ...patch });
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.error.includes("\n")).toBe(false);
    expect(planItemFromData(null).ok).toBe(false);
  });

  it("reaches the gate of the store under the collection plan_items", () => {
    const rec = (data: unknown) => ({ collection: "plan_items", id: uuid(1), data, hlc: stamp(1), deleted: false });
    expect(validateRecord(rec(good), DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(rec({ ...good, slot: "" }), DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
  });
});
