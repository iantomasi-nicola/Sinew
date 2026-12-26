import type { ReactElement } from "react";
import { SwipeBack } from "../../components/SwipeBack";
import { useCatalog } from "../../i18n/catalog";
import { swipeById, type SwipeId } from "./table";
import { GESTURE_WORDS } from "./words";

/** The word and icon behind a swiped row, taken from the table by id. */
function Revealed({ id }: { readonly id: SwipeId }) {
  const t = useCatalog(GESTURE_WORDS);
  return <SwipeBack icon={swipeById(id).icon} label={t(id)} />;
}

/** What a row needs besides the action itself to be swipeable: `<ListItem {...swipeOf("shop.buy")} onSwipeAway={…} />`. */
export function swipeOf(id: SwipeId): { readonly swipeLabel: ReactElement; readonly swipeTone: "remove" | "done" } {
  return { swipeLabel: <Revealed id={id} />, swipeTone: swipeById(id).tone };
}

/** The same for the second action of a row, swiped towards the end of the line: `<ListItem {...swipeForwardOf("plan.skip")} onSwipeForward={…} />`. */
export function swipeForwardOf(id: SwipeId): { readonly swipeForwardLabel: ReactElement; readonly swipeForwardTone: "remove" | "done" } {
  return { swipeForwardLabel: <Revealed id={id} />, swipeForwardTone: swipeById(id).tone };
}
