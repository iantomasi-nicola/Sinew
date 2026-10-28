import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import { createFood, type Aisle, type Food, type FoodInput } from "./food";
import { buildFoodIndex, DEFAULT_SEARCH_LIMIT, EXACT_NAME_BONUS, filterFoods, MATCH_SCORES, searchFoods, searchRecipes, TYPO_MIN_LENGTH } from "./foodsearch";
import { createMoney, createPrice, type Price } from "./money";
import { normalizeName } from "./offmap";
import { createQuantity, type Quantity, type Unit } from "./quantity";
import { createRecipe, type Recipe } from "./recipe";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const qty = (amount: number, unit: Unit): Quantity => value(createQuantity(amount, unit));
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};

// Synthetic data only: made-up foods and made-up codes with a correct check digit.
const EAN13 = "8000000000019";
const EAN8 = "12345670";
let counter = 0;
const food = (name: string, extra: Partial<FoodInput> = {}): Food =>
  value(createFood({ id: extra.id ?? `f${counter++}`, name, basis: "g", per100: { kcal: 100 }, source: "user", ...extra }));
const names = (foods: readonly Food[], q: string, options = {}): string[] => searchFoods(foods, q, options).hits.map((h) => h.food.name);

describe("searchFoods: reading the query", () => {
  const foods = [food("Pasta integrale"), food("Riso pasta"), food("Passata di pomodoro"), food("Latte")];

  it("ignores case, accents, punctuation and the order of the words", () => {
    expect(names(foods, "INTEGRALE, pasta!")).toEqual(["Pasta integrale"]);
    expect(names([food("Crème brûlée")], "creme brulee")).toEqual(["Crème brûlée"]);
    expect(names([food("Crème brûlée")], "CRÈME")).toEqual(["Crème brûlée"]);
  });

  it("needs every word to match (AND), as the old Engine did", () => {
    expect(names(foods, "pasta riso")).toEqual(["Riso pasta"]);
    expect(names(foods, "pasta latte")).toEqual([]);
  });

  it("an empty or punctuation-only query lists everything in browse order", () => {
    expect(searchFoods(foods, "").mode).toBe("all");
    expect(names(foods, "  ")).toEqual(["Latte", "Passata di pomodoro", "Pasta integrale", "Riso pasta"]);
    expect(names(foods, "?!")).toHaveLength(4);
  });

  it("repeated words count once", () => {
    expect(searchFoods(foods, "pasta pasta").tokens).toEqual(["pasta"]);
  });
});

describe("searchFoods: score and explanation", () => {
  it("ranks start of name > whole word > start of a longer word > inside a word > brand", () => {
    const foods = [
      food("Salsa ripasta", { id: "substring" }),
      food("Spaghetti pastacotta", { id: "prefix" }),
      food("Riso con pasta", { id: "word" }),
      food("Pasta fresca", { id: "start" }),
      food("Fusilli", { id: "brand", brand: "Pasta Reale" }),
    ];
    const ids = searchFoods(foods, "pasta").hits.map((h) => h.food.id);
    expect(ids).toEqual(["start", "word", "prefix", "substring", "brand"]);
    const kinds = searchFoods(foods, "pasta").hits.map((h) => h.matches[0]?.kind);
    expect(kinds).toEqual(["name-start", "name-word", "name-prefix", "name-substring", "brand"]);
  });

  it("a hit explains itself and its score is the sum of the points", () => {
    const hit = searchFoods([food("Pasta integrale", { brand: "Acme" })], "integrale acme").hits[0];
    expect(hit?.matches).toEqual([
      { token: "integrale", field: "name", kind: "name-word" },
      { token: "acme", field: "brand", kind: "brand" },
    ]);
    expect(hit?.score).toBe(MATCH_SCORES["name-word"] + MATCH_SCORES.brand);
  });

  it("an exact name (any word order) beats a longer name", () => {
    const foods = [food("Mela verde"), food("Mela"), food("Melanzana")];
    expect(names(foods, "mela")).toEqual(["Mela", "Mela verde", "Melanzana"]);
    const exact = searchFoods(foods, "verde mela").hits[0];
    expect(exact?.exactName).toBe(true);
    expect(exact?.score).toBe(MATCH_SCORES["name-start"] + MATCH_SCORES["name-word"] + EXACT_NAME_BONUS);
  });

  it("finds a food by its brand when the name does not say it", () => {
    expect(names([food("Biscotti", { brand: "Mulino Bianco" })], "mulino biscotti")).toEqual(["Biscotti"]);
  });
});

describe("searchFoods: typos and endings", () => {
  const foods = [food("Pomodoro"), food("Banana"), food("Riso"), food("Uova"), food("Mela")];

  it("tolerates one wrong, missing, extra or swapped letter above the minimum length", () => {
    expect(TYPO_MIN_LENGTH).toBe(5);
    expect(names(foods, "pomodro")).toEqual(["Pomodoro"]); // missing
    expect(names(foods, "pomidoro")).toEqual(["Pomodoro"]); // wrong
    expect(names(foods, "pomodooro")).toEqual(["Pomodoro"]); // extra
    expect(names(foods, "bunena")).toEqual([]); // two edits away
    expect(names(foods, "banaan")).toEqual(["Banana"]); // swapped
  });

  it("does not correct short words: «riza» is not «riso»", () => {
    expect(names(foods, "riza")).toEqual([]);
  });

  it("tolerates a typo while the word is still being typed", () => {
    expect(names(foods, "pomidor")).toEqual(["Pomodoro"]);
  });

  it("does not correct a number", () => {
    expect(names([food("Pane 00")], "pane 01")).toEqual([]);
  });

  it("accepts another ending (plural, gender) from four letters", () => {
    expect(names(foods, "mele")).toEqual(["Mela"]);
    expect(names(foods, "uovo")).toEqual(["Uova"]);
    expect(names([food("Egg"), food("Tomato")], "eggs")).toEqual(["Egg"]);
    expect(names([food("Egg"), food("Tomato")], "tomatoes")).toEqual(["Tomato"]);
  });

  it("ranks a typo below every exact kind of match", () => {
    const hits = searchFoods([food("Pomodoro"), food("Passata", { brand: "Pomodoro Rosso" })], "pomodro").hits;
    expect(hits.map((h) => h.matches[0]?.kind)).toEqual(["typo", "typo"]);
    expect(MATCH_SCORES.typo).toBeLessThan(MATCH_SCORES.ending);
    expect(MATCH_SCORES.ending).toBeLessThan(MATCH_SCORES.ingredient);
  });
});

describe("searchFoods: barcode", () => {
  const foods = [food("Pasta", { barcode: EAN13 }), food("Latte", { barcode: EAN8 }), food("Riso", { barcode: null })];

  it("a typed valid code searches by code, in any written form", () => {
    for (const q of [EAN13, "800 0000 000019", "8000000000019 ", "08000000000019"]) {
      const r = searchFoods(foods, q);
      expect(r.mode).toBe("barcode");
      expect(r.hits.map((h) => h.food.name)).toEqual(["Pasta"]);
      expect(r.hits[0]?.matches[0]).toEqual({ token: EAN13, field: "barcode", kind: "barcode" });
    }
    expect(names(foods, EAN8)).toEqual(["Latte"]);
  });

  it("a valid code nobody has finds nothing (the app can offer to look it up)", () => {
    const r = searchFoods(foods, "036000291452");
    expect(r.mode).toBe("barcode");
    expect(r.hits).toEqual([]);
  });

  it("digits that are not a valid code are an ordinary text query", () => {
    const r = searchFoods([food("Pane 8000")], "8000");
    expect(r.mode).toBe("text");
    expect(r.hits).toHaveLength(1);
    expect(searchFoods(foods, "8000000000018").mode).toBe("text"); // wrong check digit
  });

  it("finds a food stored as a 12-digit UPC when the 13-digit form is typed", () => {
    expect(names([food("Cereali", { barcode: "036000291452" })], "0036000291452")).toEqual(["Cereali"]);
    expect(names([food("Cereali", { barcode: "0036000291452" })], "036000291452")).toEqual(["Cereali"]);
  });
});

describe("searchFoods: order, limit, options", () => {
  it("equal scores: starred first, then more used, then name, then id", () => {
    const foods = [food("Mela B", { id: "b" }), food("Mela A", { id: "a" }), food("Mela C", { id: "c" }), food("Mela D", { id: "d" })];
    expect(names(foods, "mela")).toEqual(["Mela A", "Mela B", "Mela C", "Mela D"]);
    expect(names(foods, "mela", { habits: new Map([["c", 5], ["d", 2]]) })).toEqual(["Mela C", "Mela D", "Mela A", "Mela B"]);
    expect(names(foods, "mela", { favorites: new Set(["d"]), habits: new Map([["c", 5]]) })).toEqual(["Mela D", "Mela C", "Mela A", "Mela B"]);
  });

  it("a better match is never overtaken by a favourite", () => {
    const foods = [food("Pasta", { id: "p" }), food("Riso e pasta", { id: "r" })];
    expect(searchFoods(foods, "pasta", { favorites: new Set(["r"]) }).hits[0]?.food.id).toBe("p");
  });

  it("same names, different ids: the id decides", () => {
    const foods = [food("Pane", { id: "z" }), food("Pane", { id: "a" })];
    expect(searchFoods(foods, "pane").hits.map((h) => h.food.id)).toEqual(["a", "z"]);
  });

  it("limits the hits but reports how many were found", () => {
    const foods = Array.from({ length: 80 }, (_, i) => food(`Pane ${String(i).padStart(2, "0")}`));
    const r = searchFoods(foods, "pane");
    expect(r.hits).toHaveLength(DEFAULT_SEARCH_LIMIT);
    expect(r.total).toBe(80);
    expect(searchFoods(foods, "pane", { limit: 3 }).hits).toHaveLength(3);
    expect(searchFoods(foods, "pane", { limit: 0 }).hits).toHaveLength(DEFAULT_SEARCH_LIMIT);
    expect(searchFoods(foods, "pane", { limit: 2.5 }).hits).toHaveLength(DEFAULT_SEARCH_LIMIT);
  });

  it("leaves out what `include` refuses, also in a barcode search", () => {
    const foods = [food("Pasta A", { id: "a", barcode: EAN13 }), food("Pasta B", { id: "b" })];
    const include = (f: Food): boolean => f.id !== "a";
    expect(names(foods, "pasta", { include })).toEqual(["Pasta B"]);
    expect(names(foods, EAN13, { include })).toEqual([]);
  });

  it("a repeated id keeps the first food", () => {
    const foods = [food("Pane", { id: "x" }), food("Pane integrale", { id: "x" })];
    expect(names(foods, "pane")).toEqual(["Pane"]);
  });

  it("does not change its input", () => {
    const foods = Object.freeze([food("B"), food("A")]);
    const favorites = new Set(["A"]);
    searchFoods(foods, "a", { favorites });
    expect(foods.map((f) => f.name)).toEqual(["B", "A"]);
    expect([...favorites]).toEqual(["A"]);
  });

  it("an index gives the same answer as the list", () => {
    const foods = [food("Pasta"), food("Passata"), food("Riso", { barcode: EAN13 })];
    const index = buildFoodIndex(foods);
    for (const q of ["pas", "riso", EAN13, "", "pasat"]) expect(searchFoods(index, q)).toEqual(searchFoods(foods, q));
  });
});

describe("searchFoods: highlight", () => {
  it("gives offsets in the original text, not in the normalised one", () => {
    const hit = searchFoods([food("Crème brûlée")], "brulee").hits[0];
    expect(hit?.highlight.name).toEqual([{ start: 6, end: 12 }]);
    expect("Crème brûlée".slice(6, 12)).toBe("brûlée");
  });

  it("covers every word, merges touching spans and skips punctuation", () => {
    const f = food("Pasta, integrale (bio)");
    const r = searchFoods([f], "bio pasta").hits[0];
    expect(r?.highlight.name.map((x) => f.name.slice(x.start, x.end))).toEqual(["Pasta", "bio"]);
    const merged = searchFoods([food("Pastapasta")], "pasta astapa").hits[0];
    expect(merged?.highlight.name).toEqual([{ start: 0, end: 7 }]);
  });

  it("highlights the brand when the brand matched", () => {
    const hit = searchFoods([food("Biscotti", { brand: "Mulino Bianco" })], "bianco").hits[0];
    expect(hit?.highlight.brand).toEqual([{ start: 7, end: 13 }]);
    expect(hit?.highlight.name).toEqual([]);
  });

  it("highlights the whole word that a typo matched", () => {
    const hit = searchFoods([food("Pomodoro rosso")], "pomidoro").hits[0];
    expect(hit?.highlight.name).toEqual([{ start: 0, end: 8 }]);
  });

  it("is empty for the browse list and for a barcode", () => {
    expect(searchFoods([food("Pane")], "").hits[0]?.highlight).toEqual({ name: [], brand: [] });
    expect(searchFoods([food("Pane", { barcode: EAN13 })], EAN13).hits[0]?.highlight).toEqual({ name: [], brand: [] });
  });

  it("handles letters outside the basic plane", () => {
    const f = food("Mela 🍎 verde");
    const hit = searchFoods([f], "verde").hits[0];
    expect(hit?.highlight.name.map((x) => f.name.slice(x.start, x.end))).toEqual(["verde"]);
  });

  it("copes with accents written as a letter plus a combining mark", () => {
    const f = food("Crème");
    const hit = searchFoods([f], "creme").hits[0];
    expect(hit?.highlight.name).toEqual([{ start: 0, end: f.name.length }]);
  });
});

describe("filterFoods", () => {
  const price = (): Price => value(createPrice(value(createMoney(199, "EUR")), qty(1, "kg"), "user", day("2026-10-01"), true));
  const a = food("A", { id: "a", aisle: "dairy", source: "label", confirmed: true, packSize: qty(500, "g"), pieceSize: qty(30, "g") });
  const b = food("B", { id: "b", aisle: "bakery", source: "open-food-facts", confirmed: false });
  const c = food("C", { id: "c", source: "user", confirmed: true, packSize: qty(1, "kg") });
  const all = [a, b, c];
  const ids = (fs: readonly Food[]): string[] => fs.map((f) => f.id);

  it("no filter keeps everything in order", () => {
    expect(ids(filterFoods(all, {}))).toEqual(["a", "b", "c"]);
  });

  it("by aisle (a list is OR, null is «no aisle»)", () => {
    expect(ids(filterFoods(all, { aisles: ["dairy"] }))).toEqual(["a"]);
    expect(ids(filterFoods(all, { aisles: ["dairy", "bakery"] }))).toEqual(["a", "b"]);
    expect(ids(filterFoods(all, { aisles: [null] }))).toEqual(["c"]);
    expect(ids(filterFoods(all, { aisles: [] }))).toEqual(["a", "b", "c"]);
    const other: Aisle = "other";
    expect(ids(filterFoods(all, { aisles: [other] }))).toEqual([]);
  });

  it("by source and by confirmed / to complete", () => {
    expect(ids(filterFoods(all, { sources: ["label", "user"] }))).toEqual(["a", "c"]);
    expect(ids(filterFoods(all, { confirmed: true }))).toEqual(["a", "c"]);
    expect(ids(filterFoods(all, { confirmed: false }))).toEqual(["b"]);
  });

  it("by price from the map the caller passes; without a map nobody has a price", () => {
    const prices = new Map([["b", price()]]);
    expect(ids(filterFoods(all, { hasPrice: true }, { prices }))).toEqual(["b"]);
    expect(ids(filterFoods(all, { hasPrice: false }, { prices }))).toEqual(["a", "c"]);
    expect(ids(filterFoods(all, { hasPrice: true }))).toEqual([]);
    expect(ids(filterFoods(all, { hasPrice: false }))).toEqual(["a", "b", "c"]);
  });

  it("by pack and by piece", () => {
    expect(ids(filterFoods(all, { hasPack: true }))).toEqual(["a", "c"]);
    expect(ids(filterFoods(all, { hasPack: false }))).toEqual(["b"]);
    expect(ids(filterFoods(all, { hasPiece: true }))).toEqual(["a"]);
    expect(ids(filterFoods(all, { hasPiece: false }))).toEqual(["b", "c"]);
  });

  it("by favourites and by hidden (hidden foods are left out unless asked for)", () => {
    const context = { favorites: new Set(["a"]), hidden: new Set(["c"]) };
    expect(ids(filterFoods(all, {}, context))).toEqual(["a", "b"]);
    expect(ids(filterFoods(all, { visibility: "hidden" }, context))).toEqual(["c"]);
    expect(ids(filterFoods(all, { visibility: "all" }, context))).toEqual(["a", "b", "c"]);
    expect(ids(filterFoods(all, { favorite: true }, context))).toEqual(["a"]);
    expect(ids(filterFoods(all, { favorite: false }, context))).toEqual(["b"]);
  });

  it("combines every field with AND", () => {
    expect(ids(filterFoods(all, { confirmed: true, hasPack: true, sources: ["user"] }))).toEqual(["c"]);
    expect(ids(filterFoods(all, { confirmed: true, aisles: ["bakery"] }))).toEqual([]);
  });

  it("does not change its input", () => {
    const input = Object.freeze([c, a]);
    filterFoods(input, { confirmed: true });
    expect(ids(input)).toEqual(["c", "a"]);
  });
});

describe("searchRecipes", () => {
  const rice = food("Riso", { id: "rice" });
  const chicken = food("Pollo", { id: "chicken" });
  const foodsById = new Map([rice, chicken].map((f) => [f.id, f]));
  const recipe = (id: string, name: string, foods: readonly Food[]): Recipe =>
    value(createRecipe({ id, name, servings: 1, ingredients: foods.map((f) => ({ foodId: f.id, quantity: qty(100, "g") })) }));
  const bowl = recipe("bowl", "Bowl del lunedì", [rice, chicken]);
  const soup = recipe("soup", "Zuppa", [rice]);
  const recipes = [soup, bowl];

  it("finds by name, with a highlight in the original text", () => {
    const r = searchRecipes(recipes, "LUNEDI");
    expect(r.hits.map((h) => h.recipe.id)).toEqual(["bowl"]);
    expect(r.hits[0]?.highlight.name).toEqual([{ start: 9, end: 15 }]);
  });

  it("finds by ingredient, below a name match, and needs the foods to know them", () => {
    expect(searchRecipes(recipes, "riso", { foodsById }).hits.map((h) => h.recipe.id)).toEqual(["bowl", "soup"]);
    expect(searchRecipes(recipes, "riso").hits).toEqual([]);
    expect(searchRecipes(recipes, "pollo", { foodsById }).hits[0]?.matches[0]).toEqual({ token: "pollo", field: "ingredient", kind: "ingredient" });
    const named = recipe("r2", "Riso al forno", [chicken]);
    expect(searchRecipes([bowl, named], "riso", { foodsById }).hits.map((h) => h.recipe.id)).toEqual(["r2", "bowl"]);
  });

  it("combines name and ingredient words, tolerates a typo and lists all for an empty query", () => {
    expect(searchRecipes(recipes, "bowl pollo", { foodsById }).hits.map((h) => h.recipe.id)).toEqual(["bowl"]);
    expect(searchRecipes(recipes, "zupa").hits).toEqual([]); // four letters: no typo correction
    expect(searchRecipes(recipes, "lunedi bowl").hits).toHaveLength(1);
    const all = searchRecipes(recipes, "");
    expect(all.mode).toBe("all");
    expect(all.hits.map((h) => h.recipe.id)).toEqual(["bowl", "soup"]);
  });

  it("favourites and habits break ties", () => {
    const a = recipe("a", "Insalata A", [rice]);
    const b = recipe("b", "Insalata B", [rice]);
    expect(searchRecipes([a, b], "insalata", { favorites: new Set(["b"]) }).hits.map((h) => h.recipe.id)).toEqual(["b", "a"]);
    expect(searchRecipes([a, b], "insalata", { habits: new Map([["b", 3]]) }).hits.map((h) => h.recipe.id)).toEqual(["b", "a"]);
  });
});

describe("properties", () => {
  const word = fc.stringMatching(/^[a-zà-ü0-9]{1,8}$/);
  const foodArb = fc
    .record({ name: fc.array(word, { minLength: 1, maxLength: 4 }).map((w) => w.join(" ")), brand: fc.option(word, { nil: null }) })
    ;
  const listArb = fc.array(foodArb, { maxLength: 25 }).map((rows) => rows.map((r, i) => food(r.name, { id: `p${i}`, brand: r.brand })));

  it("an arbitrary query never throws", () => {
    fc.assert(fc.property(listArb, fc.string({ unit: "binary" }), (foods, q) => {
      const r = searchFoods(foods, q);
      expect(r.hits.length).toBeLessThanOrEqual(DEFAULT_SEARCH_LIMIT);
      for (const h of r.hits) for (const range of [...h.highlight.name, ...h.highlight.brand]) expect(range.start).toBeLessThan(range.end);
    }), { numRuns: 200 });
  });

  it("every hit really contains the text (exact kinds, no typo tolerance involved)", () => {
    fc.assert(fc.property(listArb, word, (foods, w) => {
      for (const h of searchFoods(foods, w, { limit: 1000 }).hits) {
        const text = normalizeName(`${h.food.name} ${h.food.brand ?? ""}`);
        for (const m of h.matches) if (m.kind !== "typo" && m.kind !== "ending") expect(text).toContain(m.token);
        expect(h.matches.map((m) => m.token)).toEqual(normalizeName(w).split(" ").filter((t, i, all) => t !== "" && all.indexOf(t) === i));
      }
    }), { numRuns: 200 });
  });

  it("hits are a subset of the input without duplicates, and a hit that is a name part is found", () => {
    fc.assert(fc.property(listArb, (foods) => {
      const r = searchFoods(foods, "", { limit: 1000 });
      const ids = r.hits.map((h) => h.food.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.sort()).toEqual(foods.map((f) => f.id).sort());
      for (const f of foods) {
        const first = normalizeName(f.name).split(" ")[0] ?? "";
        if (first !== "") expect(searchFoods(foods, first, { limit: 1000 }).hits.map((h) => h.food.id)).toContain(f.id);
      }
    }), { numRuns: 100 });
  });

  it("the order does not depend on the order of the input", () => {
    fc.assert(fc.property(listArb, word, fc.integer(), (foods, q, seed) => {
      const shuffled = [...foods].sort((a, b) => ((a.id.length * 31 + seed) % 7) - ((b.id.length * 17 + seed) % 7) || (a.id < b.id ? 1 : -1));
      const ids = (fs: readonly Food[]): string[] => searchFoods(fs, q, { limit: 1000 }).hits.map((h) => h.food.id);
      expect(ids(shuffled)).toEqual(ids(foods));
      expect(ids(foods)).toEqual(ids(foods));
    }), { numRuns: 100 });
  });
});

describe("scale", () => {
  // The domain may not read a clock (lint), so the bound is the test timeout: the whole test, build included, must end in 3 s.
  it("5 000 foods: five indexed searches (and the build) end well inside the timeout", { timeout: 3000 }, () => {
    const stems = ["pasta", "riso", "latte", "mela", "pollo", "pane", "tonno", "olio", "uova", "farina"];
    const foods = Array.from({ length: 5000 }, (_, i) => food(`${stems[i % 10]} tipo ${i} ${stems[(i * 7) % 10]}`, { id: `s${i}`, brand: i % 3 === 0 ? `Marca${i % 50}` : null }));
    const index = buildFoodIndex(foods);
    const runs = ["pas", "riso tipo", "marca7", "pomodro", "zzzz"].map((q) => searchFoods(index, q));
    expect(runs[0]?.total).toBeGreaterThan(0);
    expect(runs[4]?.total).toBe(0);
  });
});
