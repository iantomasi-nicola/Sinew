import type { ReactNode } from "react";
import { cx } from "../cx";
import styles from "./Split.module.css";

export interface SplitProps {
  /** The main column: the list, the history, the chart. */
  readonly children: ReactNode;
  /** The side panel: the key figure, the form, the filters. It sticks while the main column scrolls on a desktop. */
  readonly aside: ReactNode;
  /** Put the panel on the start side (a form that comes before its history). On a phone it always comes first in reading order. */
  readonly asideStart?: boolean;
  /** On a tablet the main column becomes two tiles wide (a dashboard of short cards, like Today); the panel stays on top. */
  readonly tiles?: boolean;
  /** On a tablet the panel already sits beside the main column (a list with its total, like the shopping list). */
  readonly tablet?: boolean;
}

/** Two columns on a desktop, one on smaller screens: the panel first, then the main column. */
export function Split({ children, aside, asideStart = false, tiles = false, tablet = false }: SplitProps) {
  return (
    <div className={cx(styles["split"], asideStart && styles["start"], tiles && styles["tiles"], tablet && styles["tablet"])}>
      <div className={styles["aside"]}>{aside}</div>
      <div className={styles["main"]}>{children}</div>
    </div>
  );
}
