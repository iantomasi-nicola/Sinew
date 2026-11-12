import type { Json } from "@sinew/data";
import { record } from "./kitchen-backup";

/*
  The synthetic library of the «fill the gaps towards the limits» specs, on top of support/kitchen-backup.ts (today: two eggs at
  breakfast and the pasta recipe for 2 at lunch, 480 kcal): six invented foods with a meal role,
    chicken P (range 100–250 g), rice C, zucchini V, oil F, yogurt D, banana R (no range: the prudent range of the role),
  and the limits 1800–2200 kcal, protein at most 160 g.
*/

export const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
export const LIMITS_ID = "5e1f0000-0000-4000-8000-000000000002";

export function roled(n: number, name: string, per100: Json, role: string, portion?: Json): Json {
  const id = uuid(n);
  return record("foods", id, { id, name, brand: null, basis: "g", per100, barcode: null, source: "user", confirmed: true, role, ...(portion === undefined ? {} : { portion }) });
}

export const EXTRA: readonly Json[] = [
  roled(200, "Pollo di prova", { kcal: 165, protein: 31, carbs: 0, fat: 3.6 }, "P", { min: { amount: 100, unit: "g" }, max: { amount: 250, unit: "g" } }),
  roled(201, "Riso di prova", { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3 }, "C"),
  roled(202, "Zucchine di prova", { kcal: 17, protein: 1.2, carbs: 3.1, fat: 0.3 }, "V"),
  roled(203, "Olio di prova", { kcal: 884, protein: 0, carbs: 0, fat: 100 }, "F"),
  roled(204, "Yogurt di prova", { kcal: 59, protein: 10, carbs: 3.6, fat: 0.4 }, "D"),
  roled(205, "Banana di prova", { kcal: 89, protein: 1.1, carbs: 23, fat: 0.3 }, "R"),
  record("nutrition_targets", LIMITS_ID, { kcal: { min: 1800, max: 2200 }, protein: { max: 160 } }),
];

export const ignorable = (e: string): boolean => e.includes("net::ERR_INTERNET_DISCONNECTED") || e.includes("Failed to load resource");
/** «1980 kcal su 2200» → 1980 (a grouping dot, if any, is dropped). */
export const kcalOf = (text: string): number => Number((/([\d.]+)\s*kcal/.exec(text)?.[1] ?? "NaN").replace(/\./g, ""));
