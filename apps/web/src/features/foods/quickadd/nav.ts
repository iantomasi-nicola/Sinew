import { AI_FILL_HASH } from "../aifill/nav";
import { emptyForm, type FoodDraft } from "../lib/food-form";

/** The routes the quick-add buttons lead to. Each one is a screen with an address of its own. */
export const QUICK_ADD_PATHS = {
  scan: "/foods/scan",
  photo: "/foods/photo",
  off: "/foods/off",
  manual: "/foods/new",
} as const;

/** The longest description sent to the editor (the AI sheet shows it before anything leaves the device). */
export const DESCRIBE_MAX = 300;

/** The Open Food Facts page of a barcode (the code was already checked by the caller). */
export const offProductPath = (code: string): string => `/foods/off/${code}`;

/** The search page of Open Food Facts, with the text already typed when there is some. */
export function offSearchPath(query: string): string {
  const q = query.trim();
  return q === "" ? QUICK_ADD_PATHS.off : `${QUICK_ADD_PATHS.off}?q=${encodeURIComponent(q)}`;
}

/** Where «Describe with AI» goes: the editor of a new food with the text as name and description, and the AI sheet open over it. */
export function describeTarget(text: string): { readonly to: string; readonly state: { readonly draft: FoodDraft } } {
  const clean = text.trim().replace(/\s+/g, " ").slice(0, DESCRIBE_MAX);
  return { to: `${QUICK_ADD_PATHS.manual}${AI_FILL_HASH}`, state: { draft: { form: { ...emptyForm(), name: clean, description: clean }, origin: null } } };
}
