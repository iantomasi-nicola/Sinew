import type { ReactNode } from "react";
import { cx } from "../cx";
import styles from "./Callout.module.css";

export interface CalloutProps {
  /** A few words in front, in strong type («Locked»). */
  readonly title?: string;
  readonly children: ReactNode;
  /** Inside a panel that is already a surface: no block of its own (a tonal block in a tonal panel reads as a card in a card). */
  readonly flat?: boolean;
  /** What to do about it: one main button, at most one quiet one beside it. */
  readonly action?: ReactNode;
}

/** A note that belongs to what is on screen (a state, a warning about an action): a tonal block, not a loose grey line. */
export function Callout({ title, children, flat = false, action }: CalloutProps) {
  return (
    <aside className={cx(styles["callout"], flat && styles["flat"])}>
      {title !== undefined && <strong className={styles["title"]}>{title}</strong>}
      <p className={styles["text"]}>{children}</p>
      {action !== undefined && <div className={styles["action"]}>{action}</div>}
    </aside>
  );
}
