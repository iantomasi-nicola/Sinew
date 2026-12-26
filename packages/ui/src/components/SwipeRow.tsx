import { useRef, type HTMLAttributes, type PointerEvent, type ReactNode } from "react";
import { cx } from "../cx";
import { axisOf, directionOf, follow, type Direction } from "../swipe";
import styles from "./SwipeRow.module.css";

export interface SwipeRowProps extends Omit<HTMLAttributes<HTMLLIElement>, "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "onClickCapture"> {
  /**
   * Swiping the row towards the start (touch or pen, never the mouse) past a threshold calls this; it is a shortcut, never the only way
   * (a sheet or a key does the same). Without it the row is a plain `<li>`. The child marked `data-swipe-face` follows the finger.
   */
  readonly onSwipeAway?: (() => void) | undefined;
  /** The icon and word revealed behind the row while it is swiped («Togli»). */
  readonly swipeLabel?: ReactNode;
  /** What the swipe means: `remove` (an alert tone: takes something away) or `done` (the accent tone: something is finished, bought, put back). */
  readonly swipeTone?: "remove" | "done" | undefined;
  /**
   * A second action, for the swipe TOWARDS THE END (to the right in a left-to-right language): same rules as `onSwipeAway`, same
   * threshold, always with another way to do it (a sheet, a menu, a key). The row can offer one or both.
   */
  readonly onSwipeForward?: (() => void) | undefined;
  readonly swipeForwardLabel?: ReactNode;
  readonly swipeForwardTone?: "remove" | "done" | undefined;
}

/** The actions a row offers, by direction. */
interface Offers {
  readonly start: (() => void) | undefined;
  readonly end: (() => void) | undefined;
}

interface Gesture {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  swiping: boolean;
  armed: boolean;
  direction: Direction | null;
}

/** A list entry that can be swiped away: the one gesture of every swipeable row (lists, the week of the meal plan). */
export function SwipeRow({ onSwipeAway, swipeLabel, swipeTone = "remove", onSwipeForward, swipeForwardLabel, swipeForwardTone = "done", className, children, ...rest }: SwipeRowProps) {
  const gesture = useRef<Gesture | null>(null);
  // A swipe that ends over a link would also «click» it: that one click is swallowed.
  const swallow = useRef(false);
  const swipeable = onSwipeAway !== undefined || onSwipeForward !== undefined;
  const swipe = swipeable ? swipeHandlers(gesture, swallow, { start: onSwipeAway, end: onSwipeForward }) : {};
  return (
    <li className={cx(className, swipeable && styles["swipeable"])} {...rest} {...swipe}>
      {onSwipeAway !== undefined && (
        <span className={styles["swipeBack"]} data-swipe-side="start" data-swipe-tone={swipeTone} aria-hidden="true">
          {swipeLabel}
        </span>
      )}
      {onSwipeForward !== undefined && (
        <span className={styles["swipeBack"]} data-swipe-side="end" data-swipe-tone={swipeForwardTone} aria-hidden="true">
          {swipeForwardLabel}
        </span>
      )}
      {children}
    </li>
  );
}

const reset = (li: HTMLElement): void => {
  li.style.removeProperty("--swipe-x");
  li.style.removeProperty("--swipe-progress");
  li.removeAttribute("data-swiping");
  li.removeAttribute("data-swipe-dir");
  li.removeAttribute("data-armed");
};

/** Pointer handlers of a row that can be swiped away. The movement is written as custom properties (dynamic values), not as state, so no render happens per pixel. */
function swipeHandlers(gesture: { current: Gesture | null }, swallow: { current: boolean }, offers: Offers) {
  return {
    onPointerDown: (event: PointerEvent<HTMLLIElement>): void => {
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      swallow.current = false;
      gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, swiping: false, armed: false, direction: null };
    },
    onPointerMove: (event: PointerEvent<HTMLLIElement>): void => {
      const g = gesture.current;
      if (g === null || g.id !== event.pointerId) return;
      const li = event.currentTarget;
      const dx = event.clientX - g.x;
      if (!g.swiping) {
        const axis = axisOf(dx, event.clientY - g.y);
        if (axis === "scroll") {
          gesture.current = null;
          return;
        }
        if (axis === "undecided") return;
        // The row goes the way the finger first went, if it offers an action that way; the other way is not a swipe.
        const rtl = getComputedStyle(li).direction === "rtl";
        const direction = directionOf(dx, rtl);
        if (direction === null || offers[direction] === undefined) {
          gesture.current = null;
          return;
        }
        g.swiping = true;
        g.direction = direction;
        li.setAttribute("data-swiping", "");
        li.setAttribute("data-swipe-dir", direction);
      }
      const moved = follow(dx, li.getBoundingClientRect().width, getComputedStyle(li).direction === "rtl", g.direction ?? "start");
      g.armed = moved.armed;
      li.style.setProperty("--swipe-x", `${moved.offset}px`);
      li.style.setProperty("--swipe-progress", String(moved.progress));
      if (moved.armed) li.setAttribute("data-armed", "");
      else li.removeAttribute("data-armed");
    },
    onPointerUp: (event: PointerEvent<HTMLLIElement>): void => {
      const g = gesture.current;
      if (g === null || g.id !== event.pointerId) return;
      gesture.current = null;
      if (g.swiping) swallow.current = true;
      const commit = g.swiping && g.armed;
      reset(event.currentTarget);
      if (commit && g.direction !== null) offers[g.direction]?.();
    },
    onPointerCancel: (event: PointerEvent<HTMLLIElement>): void => {
      gesture.current = null;
      reset(event.currentTarget);
    },
    onClickCapture: (event: { preventDefault: () => void; stopPropagation: () => void }): void => {
      if (!swallow.current) return;
      swallow.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
