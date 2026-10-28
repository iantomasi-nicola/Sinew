import type { ReactNode } from "react";
import { cx } from "../cx";
import styles from "./ActionBar.module.css";

export interface ActionBarProps {
  /** The one filled button of the view. */
  readonly primary?: ReactNode;
  /** Tonal buttons. */
  readonly secondary?: ReactNode;
  /** Text buttons (cancel, back). */
  readonly tertiary?: ReactNode;
  /** A `danger` button; it sits apart, at the start, so it is never pressed for the primary one. */
  readonly destructive?: ReactNode;
  /** On a phone the bar floats in glass at the bottom of the screen while its form is visible. */
  readonly sticky?: boolean;
  /** Names the group for assistive technology when the screen has more than one bar. */
  readonly label?: string;
}

/**
 * Where the actions of a view live. The order never changes: destructive at the start; tertiary, secondary and primary
 * at the end, the primary last (closest to the thumb and to the reading end). On a phone the buttons share the full width.
 */
export function ActionBar({ primary, secondary, tertiary, destructive, sticky = false, label }: ActionBarProps) {
  return (
    <div className={cx(styles["bar"], sticky && styles["sticky"])} role="group" aria-label={label}>
      {destructive !== undefined && <div className={styles["destructive"]}>{destructive}</div>}
      <div className={styles["main"]}>
        {tertiary}
        {secondary}
        {primary}
      </div>
    </div>
  );
}
