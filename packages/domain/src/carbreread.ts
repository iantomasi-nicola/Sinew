import type { IsoDate } from "./calendar";
import type { Food } from "./food";
import { netCarbs } from "./nutrition";
import { offToFoodInput, type OffProduct } from "./offmap";

/**
 * Foods saved from a USDA record before Sinew took the fibre out of the carbohydrates (24/12/2026). Their number is never rewritten on its
 * own: the record is read again and this file works out what would change, so that the person can look at it and decide. No network, no storage.
 */

/** The last day on which a record could still be read with the fibre inside (the day of the correction counts: it was not published at midnight). */
const LAST_DAY_WITH_FIBRE = "2026-12-24";
/** The stored value is the record's own, rounded to three decimals at most. */
const SAME_GRAMS = 0.01;

/** The two figures of a record that matter here, per 100 g; `null` when the record does not have it. `total` has the fibre inside. */
export type CarbsOfRecord = Readonly<{ total: number | null; fibre: number | null }>;

/**
 * What reading the record again says about the carbohydrates of a food. `same` and why: `net` they are already without fibre; `edited` they are
 * neither figure of the record, so a person (or a label) wrote them; `no-fibre` the record does not say how much fibre there is.
 */
export type CarbReread = Readonly<{ kind: "change"; before: number; after: number }> | Readonly<{ kind: "same"; why: "net" | "edited" | "no-fibre" }>;

/**
 * Whether it is worth reading the record again: a food per 100 g, from a record last read on 24/12/2026 or before, whose stored carbohydrates and
 * fibre are both above 0. With the fibre unknown or 0 there is nothing that could be taken away.
 */
export function mayCountFibreAsCarbs(food: Pick<Food, "basis" | "per100" | "reference">): boolean {
  if (food.reference === null || food.basis !== "g") return false;
  const lastRead: IsoDate = food.reference.accessedAt;
  return lastRead <= LAST_DAY_WITH_FIBRE && (food.per100.carbs ?? 0) > 0 && (food.per100.fibre ?? 0) > 0;
}

/** What would change. Only a stored value that is exactly the record's total is corrected: anything else was chosen by someone. */
export function rereadCarbs(stored: number, record: CarbsOfRecord): CarbReread {
  if (record.total === null || record.fibre === null) return { kind: "same", why: "no-fibre" };
  const near = (a: number, b: number): boolean => a - b <= SAME_GRAMS && b - a <= SAME_GRAMS;
  const net = netCarbs(record.total, record.fibre);
  if (near(stored, net)) return { kind: "same", why: "net" };
  return near(stored, record.total) ? { kind: "change", before: stored, after: net } : { kind: "same", why: "edited" };
}

/** A food saved from Open Food Facts and not written since before the correction (25/12/2026 00:00 UTC): epoch ms, exclusive. */
/** = 2026-12-25T00:00:00Z. */
const OFF_CORRECTED_AT = 1798156800000;

/**
 * Whether a food saved from Open Food Facts is worth reading again: per 100 g, with a barcode, carbohydrates and fibre both above 0, and
 * not written since before the correction. `touchedMs` is the wall clock of its last write (the record's own, since the food keeps no date).
 */
export function mayCountFibreInOffCarbs(food: Pick<Food, "basis" | "source" | "barcode"> & { readonly per100: Readonly<{ carbs?: number | null; fibre?: number | null }> }, touchedMs: number): boolean {
  if (food.source !== "open-food-facts" || food.barcode === null || food.basis !== "g") return false;
  return touchedMs < OFF_CORRECTED_AT && (food.per100.carbs ?? 0) > 0 && (food.per100.fibre ?? 0) > 0;
}

/**
 * What the product, read again, says about the carbohydrates stored for a food: the same mapping that saves a new product decides,
 * so the answer is never a second opinion. Only a stored value equal to the product's total (fibre inside) is corrected, to the net the mapping gives.
 * A product that still has no total gives nothing to correct: `no-fibre`.
 */
export function rereadOffCarbs(stored: number, product: OffProduct): CarbReread {
  const mapped = offToFoodInput(product, "reread");
  if (!mapped.ok) return { kind: "same", why: "no-fibre" };
  const carbsTotal = product.nutrients.carbsTotal ?? null;
  const { fibre } = product.nutrients;
  if (mapped.value.derived.includes("carbs-net-of-fibre") && carbsTotal !== null && fibre !== null) return rereadCarbs(stored, { total: carbsTotal, fibre });
  const now = mapped.value.input.per100.carbs ?? null;
  if (now === null || mapped.value.derived.some((d) => d === "carbs-net-unknown" || d === "carbs-may-include-fibre")) return { kind: "same", why: "no-fibre" };
  return stored - now <= SAME_GRAMS && now - stored <= SAME_GRAMS ? { kind: "same", why: "net" } : { kind: "same", why: "edited" };
}
