import { Children, type ReactNode } from "react";
import { cx } from "../cx";
import { SwipeRow } from "./SwipeRow";
import styles from "./List.module.css";

export interface ListProps {
  readonly children: ReactNode;
  /** Names the list when the screen has more than one and no visible heading names it. */
  readonly label?: string;
  /** On a wide desktop (80 rem) the rows run in two columns instead of one 70 rem line: for browsing lists with short rows. */
  readonly wide?: boolean;
  /** No panel behind the rows and no side padding: they sit on the page, told apart by space (Today). */
  readonly plain?: boolean;
}

/** A group of rows on one tonal panel: rows are told apart by a sliver of the page between them, never by lines. */
export function List({ children, label, wide = false, plain = false }: ListProps) {
  return (
    <ul className={cx(styles["list"], wide && styles["wide"], plain && styles["plain"])} aria-label={label}>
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
  /** A second action for the swipe towards the end (same rules as `onSwipeAway`; never the only way). */
  readonly onSwipeForward?: () => void;
  readonly swipeForwardLabel?: ReactNode;
  readonly swipeForwardTone?: "remove" | "done";
}

export function ListItem({ leading, title, description, value, valueNote, action, children, muted = false, large = false, onSwipeAway, swipeLabel, swipeTone = "remove", onSwipeForward, swipeForwardLabel, swipeForwardTone }: ListItemProps) {
  return (
    <SwipeRow className={cx(styles["item"], muted && styles["muted"], large && styles["large"])} onSwipeAway={onSwipeAway} swipeLabel={swipeLabel} swipeTone={swipeTone} onSwipeForward={onSwipeForward} swipeForwardLabel={swipeForwardLabel} swipeForwardTone={swipeForwardTone}>
      <div className={styles["row"]} data-swipe-face="">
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
      {Children.toArray(children).length > 0 && <div className={styles["detail"]}>{children}</div>}
    </SwipeRow>
  );
}
