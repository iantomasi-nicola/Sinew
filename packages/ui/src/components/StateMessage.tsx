import type { ReactNode } from "react";
import { cx } from "../cx";
import styles from "./StateMessage.module.css";

export interface StateMessageProps {
  readonly title: string;
  readonly children?: ReactNode;
  /** What the user can do next, usually a Button. */
  readonly action?: ReactNode;
}

/** Nothing to show yet: a quiet panel that says why and what to do. */
export function EmptyState({ title, children, action }: StateMessageProps) {
  return (
    <div className={styles["state"]}>
      <h2 className={styles["title"]}>{title}</h2>
      {children !== undefined && <p className={styles["body"]}>{children}</p>}
      {action !== undefined && <div className={styles["action"]}>{action}</div>}
    </div>
  );
}

/** Something failed: announced right away, with a way forward. The mark and the title carry the error colour, not the panel. */
export function ErrorState({ title, children, action }: StateMessageProps) {
  return (
    <div className={cx(styles["state"], styles["error"])} role="alert">
      <h2 className={styles["title"]}>
        <span className={styles["mark"]} aria-hidden="true">
          !
        </span>
        {title}
      </h2>
      {children !== undefined && <p className={styles["body"]}>{children}</p>}
      {action !== undefined && <div className={styles["action"]}>{action}</div>}
    </div>
  );
}
