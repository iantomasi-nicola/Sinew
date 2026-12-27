import { swipeForwardOf } from "../gestures/swipeOf";
import type { Controls } from "./controls";
import type { Line } from "./mealplan";

/**
 * The swipe towards the end of a row of the plan: «Salta» for an entry still to eat, «Rimetti» for one that was skipped. An entry already
 * eaten has none (it is a fact: the person takes it back first). The word and tone come from the gesture table.
 */
export function skipSwipe(line: Line, controls: Pick<Controls, "skipLine">) {
  if (line.eaten) return {};
  const toggle = (): void => void controls.skipLine(line, !line.skipped);
  return line.skipped ? { onSwipeForward: toggle, ...swipeForwardOf("plan.unskip") } : { onSwipeForward: toggle, ...swipeForwardOf("plan.skip") };
}
