import type { ReactNode } from "react";
import { cx } from "../cx";
import styles from "./Snackbar.module.css";

export interface SnackbarProps {
  readonly children: ReactNode;
  /** One text action, usually Undo. */
  readonly action?: ReactNode;
  /** A failure: announced at once and marked with the error colour. */
  readonly error?: boolean;
}

/**
 * The result of the last action, in a glass capsule above the navigation. It never moves the content, and the region
 * is announced politely (or at once for a failure).
 */
export function Snackbar({ children, action, error = false }: SnackbarProps) {
  return (
    <div className={cx(styles["snackbar"], error && styles["error"])} role={error ? "alert" : "status"}>
      <span className={styles["text"]}>{children}</span>
      {action !== undefined && <span className={styles["action"]}>{action}</span>}
    </div>
  );
}
