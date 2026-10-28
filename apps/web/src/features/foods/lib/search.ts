import { normalizeName, type Food } from "@sinew/domain";
import type { Loaded } from "./records";

export type Sort = "name" | "recent";

/** Every word typed must be in the name or the brand; digits are also looked for in the barcode. */
export function matchesFood(food: Food, query: string): boolean {
  const words = normalizeName(query).split(" ").filter((w) => w !== "");
  if (words.length === 0) return true;
  const haystack = normalizeName(`${food.name} ${food.brand ?? ""}`);
  if (words.every((w) => haystack.includes(w))) return true;
  const digits = query.replace(/[\s-]/g, "");
  return /^\d{3,}$/.test(digits) && food.barcode !== null && food.barcode.includes(digits);
}

export function orderFoods(loaded: Loaded<Food>, query: string, sort: Sort, locale: string): readonly Food[] {
  const needle = normalizeName(query);
  const rank = (food: Food): number => (needle !== "" && normalizeName(food.name).startsWith(needle) ? 0 : 1);
  const byName = (a: Food, b: Food): number => a.name.localeCompare(b.name, locale, { sensitivity: "base", numeric: true });
  const recent = (a: Food, b: Food): number => (loaded.touched.get(b.id) ?? 0) - (loaded.touched.get(a.id) ?? 0);
  return loaded.items
    .filter((food) => matchesFood(food, query))
    .sort((a, b) => rank(a) - rank(b) || (sort === "recent" ? recent(a, b) || byName(a, b) : byName(a, b)));
}
