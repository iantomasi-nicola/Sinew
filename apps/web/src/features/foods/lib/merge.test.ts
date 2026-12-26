import type { StoredRecord } from "@sinew/data";
import { describe, expect, it } from "vitest";
import { planMerge } from "./merge";

const KEEP = "00000000-0000-4000-8000-00000000000a";
const DROP = "00000000-0000-4000-8000-00000000000b";
const rec = (collection: string, n: number, data: unknown, deleted = false): StoredRecord => ({ collection, id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, data: deleted ? null : (data as StoredRecord["data"]), hlc: "x", deleted });

const RECORDS: readonly StoredRecord[] = [
  { collection: "foods", id: KEEP, data: { name: "Riso" }, hlc: "x", deleted: false },
  { collection: "foods", id: DROP, data: { name: "Riso (doppione)" }, hlc: "x", deleted: false },
  rec("planned_consumption", 1, { foodId: DROP, day: "2026-12-01", quantity: { amount: 80, unit: "g" } }),
  rec("planned_consumption", 2, { foodId: KEEP, day: "2026-12-02", quantity: { amount: 80, unit: "g" } }),
  rec("meal_log", 3, { entries: [{ kind: "food", foodId: DROP }, { kind: "food", foodId: KEEP }] }),
  rec("stock_movements", 4, { foodId: DROP, day: "2026-12-01" }),
  rec("recipes", 5, { name: "Risotto", ingredients: [{ foodId: DROP, quantity: { amount: 1, unit: "g" } }] }),
  rec("planned_consumption", 6, { foodId: DROP }, true),
];

describe("planMerge (SNW-337)", () => {
  it("points everything that used the duplicate at the food that stays, and deletes the duplicate", () => {
    const plan = planMerge(RECORDS, KEEP, DROP);
    expect(plan.puts.map((p) => `${p.key.collection}/${p.key.id.slice(-2)}`).sort()).toEqual(["meal_log/03", "planned_consumption/01", "recipes/05", "stock_movements/04"]);
    expect(JSON.stringify(plan.puts)).not.toContain(DROP);
    expect(plan.removes).toEqual([{ collection: "foods", id: DROP }]);
    expect(plan.moved).toEqual({ meal_log: 1, planned_consumption: 1, recipes: 1, stock_movements: 1 });
  });

  it("leaves untouched what never named the duplicate, and ignores deleted records", () => {
    const plan = planMerge(RECORDS, KEEP, DROP);
    expect(plan.puts.some((p) => p.key.id.endsWith("02") || p.key.id.endsWith("06"))).toBe(false);
  });

  it("gives back every record as it was, and takes away what the merge created", () => {
    const plan = planMerge(RECORDS, KEEP, DROP);
    const undo = Object.fromEntries(plan.undo.map((u) => [`${u.collection}/${u.id.slice(-2)}`, u.data]));
    expect(undo["foods/0b"]).toEqual({ name: "Riso (doppione)" });
    expect(undo["planned_consumption/01"]).toMatchObject({ foodId: DROP });
  });

  it("keeps one price and one set of vitamins per food: the duplicate's go if the food already has them, else they move", () => {
    const records = [
      ...RECORDS,
      rec("food_prices", 20, { foodId: KEEP, price: 1 }),
      rec("food_prices", 21, { foodId: DROP, price: 2 }),
      rec("food_micros", 22, { foodId: DROP, per100: {} }),
    ];
    const plan = planMerge(records, KEEP, DROP);
    expect(plan.removes.map((k) => `${k.collection}/${k.id.slice(-2)}`).sort()).toEqual(["food_prices/21", "foods/0b"]);
    expect(plan.puts.find((p) => p.key.collection === "food_micros")?.data).toEqual({ foodId: KEEP, per100: {} });
  });

  it("moves the mark of the duplicate (a favourite) to the food that stays unless it has its own", () => {
    const own = planMerge([...RECORDS, { collection: "food_marks", id: DROP, data: { kind: "food", mark: "favourite" }, hlc: "x", deleted: false }], KEEP, DROP);
    expect(own.puts.find((p) => p.key.collection === "food_marks")).toEqual({ key: { collection: "food_marks", id: KEEP }, data: { kind: "food", mark: "favourite" } });
    expect(own.removes).toContainEqual({ collection: "food_marks", id: DROP });
    expect(own.undo).toContainEqual({ collection: "food_marks", id: KEEP, data: null });
    const both = planMerge([...RECORDS, { collection: "food_marks", id: DROP, data: { kind: "food", mark: "excluded" }, hlc: "x", deleted: false }, { collection: "food_marks", id: KEEP, data: { kind: "food", mark: "favourite" }, hlc: "x", deleted: false }], KEEP, DROP);
    expect(both.puts.some((p) => p.key.collection === "food_marks")).toBe(false);
  });

  it("refuses to merge a food into itself", () => {
    expect(planMerge(RECORDS, KEEP, KEEP).removes).toEqual([]);
  });
});
