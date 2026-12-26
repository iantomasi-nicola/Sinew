import { describe, expect, it } from "vitest";
import { FOODS, ID, PLAN, RECIPE } from "../../test-support/kitchen";
import { filterPicks, parsePick, pickText, refsOfPick } from "./library";
import type { Data } from "./mealplan";

const DATA: Data = { foods: new Map(FOODS.map((f) => [f.id, f])), recipes: new Map([[RECIPE.id, RECIPE]]), plan: PLAN, log: [], prices: new Map() };

describe("library picks", () => {
  it("round-trips through the text used in the URL and the drag data, and refuses anything else", () => {
    expect(parsePick(pickText({ kind: "recipe", id: ID.recipe }))).toEqual({ kind: "recipe", id: ID.recipe });
    expect(parsePick("drink:abc")).toBeNull();
    expect(parsePick("food:")).toBeNull();
    expect(parsePick(null)).toBeNull();
  });

  it("turns a recipe into its ingredients for ONE serving (160 g + 200 g make 2 servings: 80 g and 100 g)", () => {
    const refs = refsOfPick({ kind: "recipe", id: ID.recipe }, DATA);
    expect(refs.ok && refs.value.map((r) => (r.kind === "food" ? [r.foodId, r.quantity.amount, r.quantity.unit] : null))).toEqual([
      [ID.pasta, 80, "g"],
      [ID.sauce, 100, "g"],
    ]);
  });

  it("turns a food into one entry with the amount planned last (3 eggs on Tuesday), or 100 g when never planned", () => {
    const eggs = refsOfPick({ kind: "food", id: ID.eggs }, DATA);
    expect(eggs.ok && eggs.value[0]?.kind === "food" && eggs.value[0].quantity).toMatchObject({ amount: 3, unit: "piece" });
    const pasta = refsOfPick({ kind: "food", id: ID.pasta }, DATA);
    expect(pasta.ok && pasta.value[0]?.kind === "food" && pasta.value[0].quantity).toMatchObject({ amount: 100, unit: "g" });
  });

  it("reports an unknown food or recipe instead of adding nothing", () => {
    expect(refsOfPick({ kind: "food", id: "nope" }, DATA)).toEqual({ ok: false, error: "unknown-food" });
    expect(refsOfPick({ kind: "recipe", id: "nope" }, DATA)).toEqual({ ok: false, error: "unknown-recipe" });
  });
});

describe("filterPicks: the library narrowed to the favourites and to the pantry (SNW-602)", () => {
  const foods = FOODS.slice(0, 3);
  const marked: Data = { ...DATA, marks: { favouriteFoods: new Set([foods[0]?.id ?? ""]), favouriteRecipes: new Set(), excludedFoods: new Set(), excludedRecipes: new Set() } };
  const stocked = (pick: { readonly id: string }): boolean => pick.id === foods[0]?.id || pick.id === foods[1]?.id;

  it("changes nothing with no filter on", () => {
    expect(filterPicks(foods, "food", { favourites: false, pantry: false }, marked, stocked)).toEqual(foods);
  });
  it("keeps only the favourites, only what is in the pantry, or what is both", () => {
    expect(filterPicks(foods, "food", { favourites: true, pantry: false }, marked, stocked).map((f) => f.id)).toEqual([foods[0]?.id]);
    expect(filterPicks(foods, "food", { favourites: false, pantry: true }, marked, stocked).map((f) => f.id)).toEqual([foods[0]?.id, foods[1]?.id]);
    expect(filterPicks(foods, "food", { favourites: true, pantry: true }, marked, stocked).map((f) => f.id)).toEqual([foods[0]?.id]);
  });
  it("has no favourite at all when nothing is marked", () => {
    expect(filterPicks(foods, "food", { favourites: true, pantry: false }, DATA, stocked)).toEqual([]);
  });
});
