import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "./Button";
import { List } from "./List";
import styles from "./List.module.css";

/** Rows drawn first, and added each time the end of the list comes near: enough for a phone screen and a half, cheap to draw. */
export const WINDOW_STEP = 60;

export interface WindowedListProps<T> {
  readonly items: readonly T[];
  readonly itemKey: (item: T) => string;
  /** Draws one row (a `ListItem`). Called only for the rows in the window, never for the whole list. */
  readonly children: (item: T) => ReactNode;
  /** The words of the «show more» button, given how many rows are still hidden (the button is also what keyboard and screen reader users reach). */
  readonly moreLabel: (hidden: number) => string;
  /** When this changes (a new search, filter or order) the window goes back to the first rows. */
  readonly resetKey?: string;
  readonly step?: number;
  readonly label?: string;
  readonly wide?: boolean;
}

/**
 * A `List` that draws only the first rows of a long list and adds more as the end comes near (or on the button). A pantry or a food
 * archive after years of use has thousands of rows: drawn all at once they cost seconds and hundreds of thousands of DOM nodes
 * (docs/PERFORMANCE.md). The list is the same one, in the same order; only how much of it exists in the page changes.
 */
export function WindowedList<T>({ items, itemKey, children, moreLabel, resetKey = "", step = WINDOW_STEP, label, wide }: WindowedListProps<T>) {
  const [shown, setShown] = useState({ key: resetKey, count: step });
  // A new key starts again from the top, during this render (no frame with the old window).
  if (shown.key !== resetKey) setShown({ key: resetKey, count: step });
  const count = shown.key === resetKey ? shown.count : step;
  const hasMore = items.length > count;
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const node = end.current;
    if (!hasMore || node === null || typeof IntersectionObserver === "undefined") return undefined;
    const watch = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setShown((s) => ({ key: s.key, count: s.count + step })), {
      rootMargin: "0px 0px 600px 0px",
    });
    watch.observe(node);
    return () => watch.disconnect();
  }, [count, hasMore, step]);
  return (
    <List {...(label === undefined ? {} : { label })} {...(wide === undefined ? {} : { wide })}>
      {items.slice(0, count).map((item) => (
        <Fragment key={itemKey(item)}>{children(item)}</Fragment>
      ))}
      {hasMore && (
        <li ref={end} className={styles["more"]}>
          <Button variant="text" onClick={() => setShown({ key: resetKey, count: count + step })}>
            {moreLabel(items.length - count)}
          </Button>
        </li>
      )}
    </List>
  );
}
