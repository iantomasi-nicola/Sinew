import { normalizeName, type Food } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import type { Loaded } from "./records";
import { filterFoods, matchesFood, orderFoods, type Sort } from "./search";

const NAMES = ["Pasta integrale", "Pasta di semola", "Pane", "Riso basmati", "Latte parzialmente scremato", "Yogurt greco", "Mela", "Èmmental", "Pasticcini", "Pere", "pasta frolla", "Zucchine"];

function foods(n: number, reads?: { name: number }): Food[] {
  return Array.from({ length: n }, (_, i) => {
    const food = { id: `f${String(i).padStart(5, "0")}`, brand: i % 4 === 0 ? "Marca Alfa" : null, barcode: i % 9 === 0 ? `80012345${String(i).padStart(5, "0")}` : null };
    const name = `${NAMES[i % NAMES.length] as string} ${String(i)}`;
    return Object.defineProperty(food, "name", { enumerable: true, get: () => { if (reads !== undefined) reads.name++; return name; } }) as unknown as Food;
  });
}
const loadedOf = (items: Food[]): Loaded<Food> => ({ items, unreadable: [], touched: new Map(items.map((f, i) => [f.id, (i * 7919) % 1000])) });

/** The way it was written before the index: every call normalises, filters and collates everything. */
function reference(loaded: Loaded<Food>, query: string, sort: Sort, locale: string): readonly Food[] {
  const needle = normalizeName(query);
  const rank = (food: Food): number => (needle !== "" && normalizeName(food.name).startsWith(needle) ? 0 : 1);
  const byName = (a: Food, b: Food): number => a.name.localeCompare(b.name, locale, { sensitivity: "base", numeric: true });
  const recent = (a: Food, b: Food): number => (loaded.touched.get(b.id) ?? 0) - (loaded.touched.get(a.id) ?? 0);
  return loaded.items.filter((food) => matchesFood(food, query)).sort((a, b) => rank(a) - rank(b) || (sort === "recent" ? recent(a, b) || byName(a, b) : byName(a, b)));
}

describe("orderFoods", () => {
  it("gives the same list as the unindexed version, for every query, order and language", () => {
    const loaded = loadedOf(foods(400));
    for (const locale of ["it", "en"]) {
      for (const sort of ["name", "recent"] as const) {
        for (const query of ["", "pasta", "PASTA int", "emmental", "marca", "zz", "8001234500", " pa  "]) {
          expect(orderFoods(loaded, query, sort, locale).map((f) => f.id)).toEqual(reference(loaded, query, sort, locale).map((f) => f.id));
        }
      }
    }
  });

  it("reads the names of the foods once, not once per keystroke", () => {
    const reads = { name: 0 };
    const loaded = loadedOf(foods(2000, reads));
    orderFoods(loaded, "", "name", "it");
    const afterIndex = reads.name;
    for (const query of ["p", "pa", "pas", "past", "pasta", "pasta i"]) orderFoods(loaded, query, "name", "it");
    // Only the first call prepares the names; the six keystrokes after it read none of them again.
    expect(reads.name - afterIndex).toBe(0);
    expect(afterIndex).toBeLessThanOrEqual(2000 * 3);
  });
});

describe("filterFoods (SNW-337)", () => {
  const made = (aisle: Food["aisle"], role: Food["role"]): Food => ({ id: `${String(aisle)}-${String(role)}`, aisle, role }) as unknown as Food;
  const all = [made("dairy", "D"), made("dairy", null), made("meat", "P"), made(null, "P"), made(null, null)];

  it("keeps everything when nothing is asked", () => {
    expect(filterFoods(all, { aisle: "", role: "" })).toHaveLength(5);
  });
  it("narrows by aisle, by role, and by both", () => {
    expect(filterFoods(all, { aisle: "dairy", role: "" }).map((f) => f.id)).toEqual(["dairy-D", "dairy-null"]);
    expect(filterFoods(all, { aisle: "", role: "P" }).map((f) => f.id)).toEqual(["meat-P", "null-P"]);
    expect(filterFoods(all, { aisle: "meat", role: "P" }).map((f) => f.id)).toEqual(["meat-P"]);
  });
  it("«none» finds the foods that have no aisle or no role: the ones the filling and the list cannot place", () => {
    expect(filterFoods(all, { aisle: "none", role: "" }).map((f) => f.id)).toEqual(["null-P", "null-null"]);
    expect(filterFoods(all, { aisle: "", role: "none" }).map((f) => f.id)).toEqual(["dairy-null", "null-null"]);
  });
  it("returns the same list when there is nothing to filter, so the window does not reset", () => {
    const list = [made("dairy", "D")];
    expect(filterFoods(list, { aisle: "", role: "" })).toBe(list);
  });
});
