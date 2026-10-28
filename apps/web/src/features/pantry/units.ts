import type { Food, Unit } from "@sinew/domain";

/** The units a person can write for this food: its own basis, plus pieces and packs when the food declares their size. */
export function unitsFor(food: Food): readonly [Unit, ...Unit[]] {
  const own: readonly [Unit, ...Unit[]] = food.basis === "g" ? ["g", "kg"] : ["ml", "l"];
  return [...own, ...(food.pieceSize === null ? [] : (["piece"] as const)), ...(food.packSize === null ? [] : (["pack"] as const))];
}
