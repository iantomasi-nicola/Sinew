import type { ReactNode } from "react";
import styles from "./VisuallyHidden.module.css";

/** Content that screen readers read and sighted users never see (data tables behind charts, status words). */
export function VisuallyHidden({ children }: { readonly children: ReactNode }) {
  return <span className={styles["hidden"]}>{children}</span>;
}
