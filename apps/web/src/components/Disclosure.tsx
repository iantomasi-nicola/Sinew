import type { ReactNode } from "react";
import styles from "./Disclosure.module.css";

/** A section that starts closed: secondary detail stays out of the way until asked for. */
export function Disclosure({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <details className={styles["section"]}>
      <summary className={styles["summary"]}>{title}</summary>
      <div className={styles["body"]}>{children}</div>
    </details>
  );
}
