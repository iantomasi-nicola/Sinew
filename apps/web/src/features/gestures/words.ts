import type { Catalog } from "../../i18n/catalog";
import type { SwipeId } from "./table";

/** The one word shown behind a swiped row, the same wherever the same thing is done. */
const it: Record<SwipeId, string> = {
  "plan.remove": "Togli",
  "log.remove": "Togli",
  "shop.buy": "Comprato",
  "shop.putBack": "Rimetti",
  "pantry.finish": "Finito",
  "sup.take": "Preso",
  "food.toMeal": "Al pasto",
  "recipe.toPlan": "Al piano",
  "train.copy": "Duplica",
};

const en: Record<SwipeId, string> = {
  "plan.remove": "Remove",
  "log.remove": "Remove",
  "shop.buy": "Bought",
  "shop.putBack": "Put back",
  "pantry.finish": "Finished",
  "sup.take": "Taken",
  "food.toMeal": "To a meal",
  "recipe.toPlan": "To the plan",
  "train.copy": "Duplicate",
};

export const GESTURE_WORDS: Catalog<SwipeId> = { it, en };
