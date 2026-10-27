import type { ReactNode } from "react";
import { cx } from "../cx";
import styles from "./StateMessage.module.css";

export interface StateMessageProps {
  readonly title: string;
  readonly children?: ReactNode;
  /** What the user can do next, usually a Button. */
  readonly action?: ReactNode;
}

/** Nothing to show yet. */
export function EmptyState({ title, children, action }: StateMessageProps) {
  return (
    <div className={styles["state"]}>
      <h2 className={styles["title"]}>{title}</h2>
      {children !== undefined && <p className={styles["body"]}>{children}</p>}
      {action}
    </div>
  );
}

/** Something failed: announced right away, with a way forward. */
export function ErrorState({ title, children, action }: StateMessageProps) {
  return (
    <div className={cx(styles["state"], styles["error"])} role="alert">
      <h2 className={styles["title"]}>{title}</h2>
      {children !== undefined && <p className={styles["body"]}>{children}</p>}
      {action}
    </div>
  );
}
