import { useRef, type HTMLAttributes, type PointerEvent, type ReactNode } from "react";
import { cx } from "../cx";
import { axisOf, follow } from "../swipe";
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
}

interface Gesture {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  swiping: boolean;
  armed: boolean;
}

/** A list entry that can be swiped away: the one gesture of every swipeable row (lists, the week of the meal plan). */
export function SwipeRow({ onSwipeAway, swipeLabel, swipeTone = "remove", className, children, ...rest }: SwipeRowProps) {
  const gesture = useRef<Gesture | null>(null);
  // A swipe that ends over a link would also «click» it: that one click is swallowed.
  const swallow = useRef(false);
  const swipe = onSwipeAway === undefined ? {} : swipeHandlers(gesture, swallow, onSwipeAway);
  return (
    <li className={cx(className, onSwipeAway !== undefined && styles["swipeable"])} data-swipe-tone={onSwipeAway === undefined ? undefined : swipeTone} {...rest} {...swipe}>
      {onSwipeAway !== undefined && (
        <span className={styles["swipeBack"]} aria-hidden="true">
          {swipeLabel}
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
  li.removeAttribute("data-armed");
};

/** Pointer handlers of a row that can be swiped away. The movement is written as custom properties (dynamic values), not as state, so no render happens per pixel. */
function swipeHandlers(gesture: { current: Gesture | null }, swallow: { current: boolean }, onSwipeAway: () => void) {
  return {
    onPointerDown: (event: PointerEvent<HTMLLIElement>): void => {
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      swallow.current = false;
      gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, swiping: false, armed: false };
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
        g.swiping = true;
        li.setAttribute("data-swiping", "");
      }
      const moved = follow(dx, li.getBoundingClientRect().width, getComputedStyle(li).direction === "rtl");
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
      if (commit) onSwipeAway();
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
