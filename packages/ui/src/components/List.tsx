import { useRef, type PointerEvent, type ReactNode } from "react";
import { cx } from "../cx";
import { axisOf, follow } from "../swipe";
import styles from "./List.module.css";

export interface ListProps {
  readonly children: ReactNode;
  /** Names the list when the screen has more than one and no visible heading names it. */
  readonly label?: string;
}

/** A group of rows on one tonal panel: rows are told apart by a sliver of the page between them, never by lines. */
export function List({ children, label }: ListProps) {
  return (
    <ul className={styles["list"]} aria-label={label}>
      {children}
    </ul>
  );
}

export interface ListItemProps {
  /** Optional mark at the start (an icon, an initial): always the same width, so the text lines up. */
  readonly leading?: ReactNode;
  /** The primary text. When it is a link, the whole row answers to it. */
  readonly title: ReactNode;
  /** Secondary lines (quantity, why, source), in the secondary tone. */
  readonly description?: ReactNode;
  /** The figure of the row, aligned at the end with tabular digits. */
  readonly value?: ReactNode;
  /** A short note under the value (provenance, unit). */
  readonly valueNote?: ReactNode;
  /** The one action of the row, at the end, in the same place on every row. */
  readonly action?: ReactNode;
  /** Detail under the row (a closed section, a form); it spans the whole width. */
  readonly children?: ReactNode;
  /** The row describes something no longer in force (undone, replaced). */
  readonly muted?: boolean;
  /** Bigger type and a taller row, to use with one hand in a hurry (the shopping list at the supermarket). */
  readonly large?: boolean;
  /**
   * Swiping the row towards the start (touch or pen) past a threshold calls this; it is a shortcut, never the only way (the row's own
   * sheet or a key does the same). The row follows the finger and shows `swipeLabel` behind it, stronger once letting go would commit.
   */
  readonly onSwipeAway?: () => void;
  /** The icon and word revealed behind the row while it is swiped («Togli»). */
  readonly swipeLabel?: ReactNode;
  /** What the swipe means: `remove` (the default, an alert tone: takes something away) or `done` (the accent tone: something is finished, bought, put back). */
  readonly swipeTone?: "remove" | "done";
}

interface Gesture {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  swiping: boolean;
  armed: boolean;
}

export function ListItem({ leading, title, description, value, valueNote, action, children, muted = false, large = false, onSwipeAway, swipeLabel, swipeTone = "remove" }: ListItemProps) {
  const gesture = useRef<Gesture | null>(null);
  // A swipe that ends over a link would also «click» it: that one click is swallowed.
  const swallow = useRef(false);
  const swipe = onSwipeAway === undefined ? {} : swipeHandlers(gesture, swallow, onSwipeAway);
  return (
    <li className={cx(styles["item"], muted && styles["muted"], large && styles["large"], onSwipeAway !== undefined && styles["swipeable"])} data-swipe-tone={onSwipeAway === undefined ? undefined : swipeTone} {...swipe}>
      {onSwipeAway !== undefined && (
        <span className={styles["swipeBack"]} aria-hidden="true">
          {swipeLabel}
        </span>
      )}
      <div className={styles["row"]}>
        {leading !== undefined && (
          <span className={styles["leading"]} aria-hidden="true">
            {leading}
          </span>
        )}
        <div className={styles["text"]}>
          <span className={styles["title"]}>{title}</span>
          {description !== undefined && <span className={styles["description"]}>{description}</span>}
        </div>
        {(value !== undefined || valueNote !== undefined || action !== undefined) && (
          <div className={styles["end"]}>
            {(value !== undefined || valueNote !== undefined) && (
              <div className={styles["value"]}>
                {value !== undefined && <span className={styles["figure"]}>{value}</span>}
                {valueNote !== undefined && <span className={styles["note"]}>{valueNote}</span>}
              </div>
            )}
            {action !== undefined && <div className={styles["action"]}>{action}</div>}
          </div>
        )}
      </div>
      {children !== undefined && <div className={styles["detail"]}>{children}</div>}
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
