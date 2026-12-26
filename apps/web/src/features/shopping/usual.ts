import { activeMovements, createQuantity, type Food, type IsoDate, type Quantity, type StockMovement } from "@sinew/domain";
import { unitsFor } from "../pantry/units";

/** A food that was bought before and the amount it is usually bought in (the last purchase that still counts). */
export interface Usual {
  readonly food: Food;
  readonly quantity: Quantity;
}

/**
 * What to offer first when adding to the list: the foods bought, the latest first, each with the amount of its last purchase, so a repeat is
 * «pick, add» with nothing to type. A purchase that was undone does not count (the ledger's own rule). Foods that no longer exist are left out.
 */
export function usualPurchases(movements: readonly StockMovement[], foods: ReadonlyMap<string, Food>): readonly Usual[] {
  const active = activeMovements(movements);
  if (!active.ok) return [];
  const last = new Map<string, { readonly day: IsoDate; readonly quantity: Quantity }>();
  for (const m of active.value) {
    if (m.kind !== "purchase") continue;
    const seen = last.get(m.foodId);
    if (seen === undefined || m.day >= seen.day) last.set(m.foodId, { day: m.day, quantity: m.quantity });
  }
  return [...last.entries()]
    .flatMap(([foodId, { day, quantity }]) => {
      const food = foods.get(foodId);
      return food === undefined ? [] : [{ food, day, quantity }];
    })
    .sort((a, b) => (a.day === b.day ? a.food.name.localeCompare(b.food.name) : a.day < b.day ? 1 : -1))
    .map(({ food, quantity }) => ({ food, quantity }));
}

/**
 * The amount a picked food starts with: what it was last bought in; else one pack, if it is sold in packs; else nothing (an unknown amount is
 * left to the person, never invented). The unit must be one the food can be written in.
 */
export function startingQuantity(food: Food, usual: readonly Usual[]): Quantity | null {
  const known = usual.find((u) => u.food.id === food.id)?.quantity;
  if (known !== undefined && unitsFor(food).includes(known.unit)) return known;
  if (food.packSize !== null) {
    const one = createQuantity(1, "pack");
    return one.ok ? one.value : null;
  }
  return null;
}
