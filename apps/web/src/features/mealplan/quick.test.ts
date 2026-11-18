import { createMealLogEntry, createPlanItem, createQuantity, type IsoDate, type MealLogEntry, type PlanItem } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { eatenIds, sweepDay, sweepMeal, whyKept } from "./quick";

const day = "2026-11-10" as IsoDate;
const other = "2026-11-11" as IsoDate;
function item(id: string, d: IsoDate, slot: string, locked = false): PlanItem {
  const q = createQuantity(100, "g");
  if (!q.ok) throw new Error("quantity");
  const made = createPlanItem({ id, day: d, slot, ref: { kind: "food", foodId: "f", quantity: q.value } });
  if (!made.ok) throw new Error(made.error);
  return locked ? Object.freeze({ ...made.value, locked: true }) : made.value;
}
function logOf(plannedItemId: string): MealLogEntry {
  const q = createQuantity(100, "g");
  if (!q.ok) throw new Error("quantity");
  const made = createMealLogEntry({ id: `l-${plannedItemId}`, day, slot: "lunch", ref: { kind: "food", foodId: "f", quantity: q.value }, plannedItemId });
  if (!made.ok) throw new Error(String(made.error));
  return made.value;
}

const plan = [item("a", day, "lunch"), item("b", day, "lunch"), item("c", day, "lunch", true), item("d", day, "dinner"), item("e", other, "lunch")];

describe("quick removals", () => {
  it("finds the eaten entries by the log", () => {
    expect([...eatenIds([logOf("b")])]).toEqual(["b"]);
  });
  it("says why one entry stays: locked or eaten, otherwise it can go", () => {
    const eaten = eatenIds([logOf("b")]);
    expect(whyKept(plan[0] as PlanItem, eaten)).toBeNull();
    expect(whyKept(plan[1] as PlanItem, eaten)).toBe("eaten");
    expect(whyKept(plan[2] as PlanItem, eaten)).toBe("locked");
  });
  it("sweeps a meal: the eaten and the locked stay and are counted", () => {
    const swept = sweepMeal(plan, { day, slot: "lunch" }, eatenIds([logOf("b")]));
    expect(swept.items.map((i) => i.id)).toEqual(["b", "c", "d", "e"]);
    expect(swept.removed).toBe(1);
    expect(swept.kept).toBe(2);
  });
  it("sweeps a day without touching the others", () => {
    const swept = sweepDay(plan, day, eatenIds([logOf("b")]));
    expect(swept.items.map((i) => i.id)).toEqual(["b", "c", "e"]);
    expect(swept.removed).toBe(2);
    expect(swept.kept).toBe(2);
  });
  it("a sweep of an empty meal removes nothing", () => {
    expect(sweepMeal(plan, { day, slot: "snack" }, new Set()).removed).toBe(0);
  });
});
