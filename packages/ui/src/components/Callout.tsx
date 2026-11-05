import type { ReactNode } from "react";
import styles from "./Callout.module.css";

export interface CalloutProps {
  /** A few words in front, in strong type («Locked»). */
  readonly title?: string;
  readonly children: ReactNode;
}

/** A note that belongs to what is on screen (a state, a warning about an action): a tonal block, not a loose grey line. */
export function Callout({ title, children }: CalloutProps) {
  return (
    <aside className={styles["callout"]}>
      {title !== undefined && <strong className={styles["title"]}>{title}</strong>}
      <p className={styles["text"]}>{children}</p>
    </aside>
  );
}
