/*
  A new food can be started from the shopping list's «Replace with…» sheet. The way back travels in the address of the editor
  (`/foods/new?back=<the list>`), is read through this check every time (only the shopping list is a place to return to),
  and after the save the list opens again with the new food already chosen (`pick=<id>`).
*/

const BACK = /^\/shopping(?:\?[^#\s]*)?$/;

/** The editor's address that remembers where to return to. */
export function newFoodHref(back: string): string {
  return `/foods/new?back=${encodeURIComponent(back)}`;
}

/** The place to return to from the editor's query string, or `null` when there is none or it is not the shopping list. */
export function readBack(search: string): string | null {
  const value = new URLSearchParams(search).get("back");
  return value !== null && value.length <= 300 && BACK.test(value) ? value : null;
}

/** The list's address with the new food chosen. */
export function withPick(back: string, foodId: string): string {
  const [path = "/shopping", query = ""] = back.split("?");
  const next = new URLSearchParams(query);
  next.set("pick", foodId);
  return `${path}?${next.toString()}`;
}
