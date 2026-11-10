import type { PlannedConsumption } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { FOODS, ID, MON, PLAN, qty, RECIPE, TUE, uuid, WED } from "../../test-support/kitchen";
import { canReplace, isEmpty, rewritten, scopeOf } from "./substitute";

const eggs = FOODS.find((f) => f.id === ID.eggs)!;
const pasta = FOODS.find((f) => f.id === ID.pasta)!;
const milk = FOODS.find((f) => f.id === ID.milk)!;
const sauce = FOODS.find((f) => f.id === ID.sauce)!;
const wish: PlannedConsumption = { id: uuid(70), foodId: ID.eggs, day: MON, quantity: qty(6, "piece") };
const base = { recipes: [RECIPE], log: [], today: MON, until: WED, plan: PLAN };

describe("scopeOf", () => {
  it("takes the plan items that are the food itself, in the window, and the wishes", () => {
    const scope = scopeOf({ ...base, foodId: ID.eggs, wishes: [wish] });
    expect(scope.planItems.map((i) => i.id)).toEqual([ID.monBreakfast, ID.tueBreakfast]);
    expect(scope.wishes).toEqual([wish]);
    expect(scope.viaRecipes).toBe(0);
  });

  it("counts, without touching them, the plan items that use the food through a recipe", () => {
    const scope = scopeOf({ ...base, foodId: ID.pasta, wishes: [] });
    expect(scope.planItems).toEqual([]);
    expect(scope.viaRecipes).toBe(2);
    expect(isEmpty(scope)).toBe(true);
  });

  it("leaves out what is outside the window and what was already eaten", () => {
    const eaten = [{ id: uuid(80), plannedItemId: ID.monBreakfast }] as never;
    const scope = scopeOf({ ...base, foodId: ID.eggs, wishes: [], today: TUE, log: eaten });
    expect(scope.planItems.map((i) => i.id)).toEqual([ID.tueBreakfast]);
    const eatenMon = scopeOf({ ...base, foodId: ID.eggs, wishes: [], log: eaten });
    expect(eatenMon.planItems.map((i) => i.id)).toEqual([ID.tueBreakfast]);
  });

  it("does not rewrite a locked item: it counts it", () => {
    const locked = PLAN.map((i) => (i.id === ID.tueBreakfast ? { ...i, locked: true } : i));
    const scope = scopeOf({ ...base, plan: locked, foodId: ID.eggs, wishes: [] });
    expect(scope.planItems.map((i) => i.id)).toEqual([ID.monBreakfast]);
    expect(scope.locked).toBe(1);
  });
});

describe("canReplace", () => {
  const scope = scopeOf({ ...base, foodId: ID.eggs, wishes: [wish] });
  it("needs the same basis and, for pieces and packs, a size on the new food", () => {
    // Eggs are counted in pieces: sauce has no piece size, so 2 pieces would mean nothing.
    expect(canReplace(eggs, sauce, scope)).toBe(false);
    // Milk is millilitres, eggs are grams.
    expect(canReplace(eggs, milk, scope)).toBe(false);
    const withPiece = { ...pasta, pieceSize: qty(80, "g") };
    expect(canReplace(eggs, withPiece, scope)).toBe(true);
    expect(canReplace(eggs, eggs, scope)).toBe(false);
  });
});

describe("rewritten", () => {
  const scope = scopeOf({ ...base, foodId: ID.eggs, wishes: [wish] });
  it("puts the new food in place of the old one with the same amounts and ids", () => {
    const out = rewritten(scope, pasta, true);
    expect(out.wishes).toEqual([{ ...wish, foodId: ID.pasta }]);
    expect(out.planItems.map((i) => [i.id, i.ref.kind === "food" ? i.ref.foodId : null, i.ref.kind === "food" ? i.ref.quantity.amount : null])).toEqual([
      [ID.monBreakfast, ID.pasta, 2],
      [ID.tueBreakfast, ID.pasta, 3],
    ]);
  });

  it("leaves the plan alone when the person says so", () => {
    expect(rewritten(scope, pasta, false).planItems).toEqual([]);
  });
});
