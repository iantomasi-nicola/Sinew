import type { IconName } from "../../icons/Icon";

/*
  THE table of the swipes of the app: the one place that says which rows can be swiped, with what word, in which tone. The screens read it
  (`swipeOf`) and the «Gesti e scorciatoie» page is drawn from it, so what the page lists is what works and nothing is said twice. The
  keys of the Meal Plan are read from their own lists (`PLAN_KEYS`, `SHORTCUTS`); the few keys that belong to no single screen are in
  `GLOBAL_KEYS` below.

  The rules of every swipe (they are the rules of `@sinew/ui` `ListItem`): touch or pen only, never a mouse; towards the start of the line;
  it commits past 35% of the row (72 px at least); there is always another way to do the same (a button, a sheet or a key); whatever
  it changes can be taken back with «Annulla»; and a row in a protected state does not move, and the screen says why.
*/

export type SwipeId = "plan.remove" | "plan.skip" | "plan.unskip" | "shop.buy" | "shop.putBack" | "pantry.finish" | "sup.take" | "log.remove" | "food.toMeal" | "recipe.toPlan" | "train.copy";

export type GestureArea = "plan" | "log" | "shop" | "pantry" | "sup" | "foods" | "recipes" | "training";

export interface SwipeGesture {
  readonly id: SwipeId;
  readonly area: GestureArea;
  /** The icon revealed behind the row. */
  readonly icon: IconName;
  /** `remove` takes something away (alert tone); `done` finishes or moves something on (accent tone). */
  readonly tone: "remove" | "done";
  /** Whether the swipe changes data (so it ends in an «Annulla») or only opens the place where the change is made. */
  readonly effect: "changes" | "opens";
  /** Which way the row is swiped: towards the `start` of the line (the default, the one action of a row) or towards its `end` (a second action). */
  readonly direction?: "end";
}

export const SWIPES: readonly SwipeGesture[] = [
  { id: "plan.remove", area: "plan", icon: "trash", tone: "remove", effect: "changes" },
  { id: "plan.skip", area: "plan", icon: "forward", tone: "done", effect: "changes", direction: "end" },
  { id: "plan.unskip", area: "plan", icon: "restore", tone: "done", effect: "changes", direction: "end" },
  { id: "log.remove", area: "log", icon: "trash", tone: "remove", effect: "changes" },
  { id: "shop.buy", area: "shop", icon: "check", tone: "done", effect: "changes" },
  { id: "shop.putBack", area: "shop", icon: "restore", tone: "done", effect: "changes" },
  { id: "pantry.finish", area: "pantry", icon: "minus", tone: "done", effect: "changes" },
  { id: "sup.take", area: "sup", icon: "check", tone: "done", effect: "changes" },
  { id: "food.toMeal", area: "foods", icon: "plus", tone: "done", effect: "opens" },
  { id: "recipe.toPlan", area: "recipes", icon: "plus", tone: "done", effect: "opens" },
  { id: "train.copy", area: "training", icon: "copy", tone: "done", effect: "changes" },
];

export function swipeById(id: SwipeId): SwipeGesture {
  const found = SWIPES.find((s) => s.id === id);
  if (found === undefined) throw new Error(`unknown swipe ${id}`);
  return found;
}

export type GlobalKeyId = "search" | "searchAgain" | "listSearch" | "undo" | "redo" | "fieldStep" | "rowAdd";

export interface GlobalKey {
  readonly id: GlobalKeyId;
  /** Drawn as key caps, one per key pressed together; `"Mod"` is Ctrl (Cmd on a Mac) and `"Shift"` is Maiusc. */
  readonly keycaps: readonly string[];
}

/** Keys that belong to the whole app or to a family of screens. */
export const GLOBAL_KEYS: readonly GlobalKey[] = [
  { id: "search", keycaps: ["Mod", "K"] },
  { id: "searchAgain", keycaps: ["Mod", "K", "Enter"] },
  { id: "listSearch", keycaps: ["/"] },
  { id: "undo", keycaps: ["Mod", "Z"] },
  { id: "redo", keycaps: ["Mod", "Shift", "Z"] },
  { id: "fieldStep", keycaps: ["↑", "↓"] },
  { id: "rowAdd", keycaps: ["A"] },
];
