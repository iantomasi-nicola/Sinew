import type { ReactNode, SelectHTMLAttributes } from "react";
import { cx } from "../cx";
import { Glyph } from "./Glyph";
import styles from "./Select.module.css";

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "className" | "multiple" | "size"> {
  /** `field`: a filled control of a form. `quiet`: a bare text with its arrow, for a sort or a filter in a bar. */
  readonly variant?: "field" | "quiet";
  /** The control is as wide as its text instead of the whole row (a unit next to a number, a sort at the end of a line). */
  readonly fit?: boolean;
  /** Only for the place of the control (flex, margin) in its parent, never for how it looks. */
  readonly className?: string | undefined;
  readonly children: ReactNode;
}

/**
 * The one drop-down: the native menu stays (it is the right one on every device), its own arrow is replaced by one the same
 * distance from the edge as the text is on the other side, so the pair never reads as a mistake.
 */
export function Select({ variant = "field", fit = false, className, children, ...rest }: SelectProps) {
  return (
    <span className={cx(styles["wrap"], variant === "quiet" && styles["quiet"], fit && styles["fit"], className)}>
      <select className={styles["select"]} {...rest}>
        {children}
      </select>
      <Glyph name="down" size={16} className={styles["caret"]} />
    </span>
  );
}
