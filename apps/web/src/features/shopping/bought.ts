import type { Food, StockMovement } from "@sinew/domain";
import { reversedIds, type Kitchen } from "../pantry/kitchen";

export type Purchased = Exclude<StockMovement, { readonly kind: "reversal" }>;

/** The purchases of today that are still in force, newest id last: what «Comprati oggi» lets you undo, even after a reload. */
export function boughtTodayOf(movements: readonly StockMovement[], kitchen: Kitchen): readonly { readonly movement: Purchased; readonly food: Food }[] {
  const undone = reversedIds(movements);
  const out: { readonly movement: Purchased; readonly food: Food }[] = [];
  for (const movement of movements) {
    if (movement.kind !== "purchase" || movement.day !== kitchen.today || undone.has(movement.id)) continue;
    const food = kitchen.foods.get(movement.foodId);
    if (food !== undefined) out.push({ movement, food });
  }
  return out.sort((a, b) => a.food.name.localeCompare(b.food.name));
}

