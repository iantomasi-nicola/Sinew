import { createFood, createQuantity, createRecipe, type Food, type Quantity, type Recipe, type Unit } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { arrangeRecipes, copyRecipeForm, energyOf, mainRole, moveItem, scaleRecipeForm } from "./recipe-tools";
import type { RecipeForm } from "./recipe-form";

const q = (amount: number, unit: Unit): Quantity => {
  const made = createQuantity(amount, unit);
  if (!made.ok) throw new Error("bad quantity");
  return made.value;
};
const food = (id: string, name: string, kcal: number | null): Food => {
  const made = createFood({ id, name, basis: "g", per100: { kcal }, source: "user" });
  if (!made.ok) throw new Error("bad food");
  return made.value;
};
const recipe = (id: string, name: string, foodId: string, grams: number, servings = 1): Recipe => {
  const made = createRecipe({ id, name, servings, ingredients: [{ foodId, quantity: q(grams, "g") }] });
  if (!made.ok) throw new Error("bad recipe");
  return made.value;
};

const FORM: RecipeForm = {
  name: "Pasta",
  servings: "2",
  ingredients: [
    { rowId: "a", foodId: "f1", quantity: { amount: 200, unit: "g" } },
    { rowId: "b", foodId: "f2", quantity: { amount: 1, unit: "piece" } },
    { rowId: "c", foodId: "f3", quantity: null },
  ],
  method: "Cuoci.",
  time: "15",
  role: "",
  portionMin: "",
  portionMax: "",
};

describe("scaleRecipeForm", () => {
  let n = 0;
  const fresh = (): string => `new-${String(++n)}`;

  it("scales every quantity by the ratio of the servings and keeps units, method and time", () => {
    const scaled = scaleRecipeForm(FORM, "5", fresh);
    expect(scaled?.servings).toBe("5");
    expect(scaled?.ingredients.map((i) => i.quantity)).toEqual([{ amount: 500, unit: "g" }, { amount: 2.5, unit: "piece" }, null]);
    expect(scaled?.method).toBe("Cuoci.");
    expect(scaled?.time).toBe("15");
  });

  it("gives every row a new id (so the fields are built again) and keeps six significant digits", () => {
    const scaled = scaleRecipeForm({ ...FORM, servings: "3" }, "4", fresh);
    expect(scaled?.ingredients.map((i) => i.rowId).every((id) => id.startsWith("new-"))).toBe(true);
    expect(scaled?.ingredients[0]?.quantity?.amount).toBe(266.667);
  });

  it("refuses servings that are not a whole number from 1 to 100, on either side", () => {
    expect(scaleRecipeForm(FORM, "0", fresh)).toBeNull();
    expect(scaleRecipeForm(FORM, "2,5", fresh)).toBeNull();
    expect(scaleRecipeForm(FORM, "101", fresh)).toBeNull();
    expect(scaleRecipeForm({ ...FORM, servings: "x" }, "3", fresh)).toBeNull();
  });

  it("scaling to the same servings changes nothing but the row ids", () => {
    expect(scaleRecipeForm(FORM, "2", fresh)?.ingredients.map((i) => i.quantity)).toEqual(FORM.ingredients.map((i) => i.quantity));
  });
});

describe("copyRecipeForm", () => {
  it("marks the name as a copy, keeps the content and builds new rows", () => {
    const copy = copyRecipeForm(FORM, "(copia)", () => "z");
    expect(copy.name).toBe("Pasta (copia)");
    expect(copy.ingredients.every((i) => i.rowId === "z")).toBe(true);
    expect(copy.ingredients.map((i) => i.foodId)).toEqual(["f1", "f2", "f3"]);
    expect(copy.method).toBe("Cuoci.");
  });

  it("never exceeds the 120 characters of a name", () => {
    expect(copyRecipeForm({ ...FORM, name: "x".repeat(120) }, "(copia)", () => "z").name).toHaveLength(120);
  });
});

describe("arrangeRecipes", () => {
  const rice = food("rice", "Riso", 350);
  const mystery = food("mystery", "Mistero", null);
  const foods = new Map([rice, mystery].map((f) => [f.id, f]));
  const light = recipe("1", "Insalata", "rice", 100); // 350
  const heavy = recipe("2", "Risotto", "rice", 300); // 1050
  const unknown = recipe("3", "Arcano", "mystery", 100); // unknown
  const all = [heavy, unknown, light];
  const touched = new Map([["1", 10], ["2", 30], ["3", 20]]);
  const names = (list: readonly Recipe[]): string[] => list.map((r) => r.name);
  const base = { query: "", order: "name", filter: "all", locale: "it" } as const;

  it("orders by name, by last change, and by energy with the unknown ones always last", () => {
    expect(names(arrangeRecipes(all, foods, touched, base))).toEqual(["Arcano", "Insalata", "Risotto"]);
    expect(names(arrangeRecipes(all, foods, touched, { ...base, order: "recent" }))).toEqual(["Risotto", "Arcano", "Insalata"]);
    expect(names(arrangeRecipes(all, foods, touched, { ...base, order: "kcal-low" }))).toEqual(["Insalata", "Risotto", "Arcano"]);
    expect(names(arrangeRecipes(all, foods, touched, { ...base, order: "kcal-high" }))).toEqual(["Risotto", "Insalata", "Arcano"]);
  });

  it("filters the complete ones and the ones with missing values, and the search words", () => {
    expect(names(arrangeRecipes(all, foods, touched, { ...base, filter: "complete" }))).toEqual(["Insalata", "Risotto"]);
    expect(names(arrangeRecipes(all, foods, touched, { ...base, filter: "incomplete" }))).toEqual(["Arcano"]);
    expect(names(arrangeRecipes(all, foods, touched, { ...base, query: "riso" }))).toEqual(["Risotto"]);
  });

  it("an unknown energy is unknown, not zero", () => {
    expect(energyOf(unknown, foods)).toEqual({ kcal: null, partial: true });
    expect(energyOf(light, foods)).toEqual({ kcal: 350, partial: false });
  });
});

describe("moveItem (SNW-1458)", () => {
  it("moves one row up or down and leaves the others in order", () => {
    expect(moveItem(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"]);
    expect(moveItem(["a", "b", "c"], 1, 1)).toEqual(["a", "c", "b"]);
  });
  it("does nothing at the ends or for a row that is not there, and returns the same list", () => {
    const rows = ["a", "b", "c"];
    expect(moveItem(rows, 0, -1)).toBe(rows);
    expect(moveItem(rows, 2, 1)).toBe(rows);
    expect(moveItem(rows, 5, -1)).toBe(rows);
  });
});

describe("mainRole (SNW-1015)", () => {
  const withRole = (id: string, role: Food["role"]): Food => ({ ...food(id, id, 100), role });
  const rows = (...r: [string, number, Unit][]): RecipeForm["ingredients"] => r.map(([foodId, amount, unit], i) => ({ rowId: String(i), foodId, quantity: { amount, unit } }));

  it("takes the role of the heaviest ingredient that has one", () => {
    const foods = new Map([["a", withRole("a", "C")], ["b", withRole("b", "P")], ["c", withRole("c", null)]]);
    expect(mainRole(rows(["a", 80, "g"], ["b", 0.2, "kg"], ["c", 900, "g"]), foods)).toBe("P");
  });
  it("is null when no ingredient has a role or a weight to compare", () => {
    const foods = new Map([["a", withRole("a", null)], ["b", withRole("b", "P")]]);
    expect(mainRole(rows(["a", 80, "g"]), foods)).toBeNull();
    expect(mainRole(rows(["b", 2, "piece"]), foods)).toBeNull();
  });
});
