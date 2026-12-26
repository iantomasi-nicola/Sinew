import { planItemToData } from "@sinew/data";
import { createPlanItem, createFood } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { day, must, qty, uuid } from "../test-support/kitchen";
import { createTestRuntime } from "../test-support/runtime";
import { commitChanges } from "./commitChanges";

const FOOD = must(createFood({ id: uuid(1), name: "Riso di prova", basis: "g", per100: { kcal: 350, protein: 7, carbs: 78, fat: 1 }, source: "user" }));
const item = (n: number) => must(createPlanItem({ id: uuid(100 + n), day: day("2026-11-02"), slot: "lunch", ref: { kind: "food", foodId: FOOD.id, quantity: qty(100, "g") } }));

describe("commitChanges", () => {
  it("writes new items and turns removed ones into tombstones, in one write", async () => {
    const { runtime, store } = await createTestRuntime();
    const ctx = runtime.data.ctx;
    const write = { collection: "plan_items" as const, toData: planItemToData };
    expect((await commitChanges(ctx, write, { put: [item(1), item(2)], remove: [] })).ok).toBe(true);
    expect((await store.list("plan_items")).length).toBe(2);
    expect((await commitChanges(ctx, write, { put: [], remove: [item(1).id] })).ok).toBe(true);
    const live = (await store.list("plan_items")).filter((r) => !r.deleted);
    expect(live.map((r) => r.id)).toEqual([item(2).id]);
  });

  it("does nothing, and says ok, when there is nothing to change; a removal of an unknown id writes nothing", async () => {
    const { runtime, store } = await createTestRuntime();
    const write = { collection: "plan_items" as const, toData: planItemToData };
    expect((await commitChanges(runtime.data.ctx, write, { put: [], remove: [item(9).id] })).ok).toBe(true);
    expect((await store.list("plan_items")).length).toBe(0);
  });
});
