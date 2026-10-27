import type { ReactNode } from "react";
import styles from "./VisuallyHidden.module.css";

export interface VisuallyHiddenProps {
  readonly children: ReactNode;
  /** `div` when the content is block level, for example a data table. */
  readonly as?: "span" | "div";
}

/** Content that screen readers read and sighted users never see (data tables behind charts, status words). */
export function VisuallyHidden({ children, as: Tag = "span" }: VisuallyHiddenProps) {
  return <Tag className={styles["hidden"]}>{children}</Tag>;
}
