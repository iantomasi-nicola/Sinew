import type { ReactNode } from "react";
import { cx } from "../cx";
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
}

export function ListItem({ leading, title, description, value, valueNote, action, children, muted = false, large = false }: ListItemProps) {
  return (
    <li className={cx(styles["item"], muted && styles["muted"], large && styles["large"])}>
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
