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
  /** Wide screens: the buttons stay together at the start instead of at the two ends of a wide row (a bar of one row of a list). */
  readonly compact?: boolean;
  /** Wide screens: the buttons keep sharing the full width, like on a phone (the closing action of a single column of fields). */
  readonly fill?: boolean;
}

/**
 * Where the actions of a view live. The order never changes. On screen: destructive at the start; tertiary, secondary and
 * primary at the end, the primary last (closest to the thumb and to the reading end). With the keyboard: tertiary, secondary,
 * primary, then destructive, so Tab from the last field reaches the primary action and a removal is never the next stop by
 * accident. On a phone the buttons share the full width.
 */
export function ActionBar({ primary, secondary, tertiary, destructive, sticky = false, label, compact = false, fill = false }: ActionBarProps) {
  return (
    <div className={cx(styles["bar"], sticky && styles["sticky"], compact && styles["compact"], fill && styles["fill"])} role="group" aria-label={label} data-sticky-bar={sticky ? "" : undefined}>
      <div className={styles["main"]}>
        {tertiary}
        {secondary}
        {primary}
      </div>
      {destructive !== undefined && <div className={styles["destructive"]}>{destructive}</div>}
    </div>
  );
}
