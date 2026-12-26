import { useId, type ReactNode } from "react";
import { cx } from "../cx";
import styles from "./Badge.module.css";

export interface BadgeProps {
  readonly children: ReactNode;
  /** `accent` for the one state worth noticing; `alert` for what is wrong now (expired); the default is quiet. The word always says it too. */
  readonly tone?: "quiet" | "accent" | "alert";
  /** What the badge means, in a full sentence: read aloud after the badge and shown as a tooltip. */
  readonly description?: string;
}

/** A small label for where something comes from or what state it is in («intervals.icu», «locked»). Not a button: it does nothing. */
export function Badge({ children, tone = "quiet", description }: BadgeProps) {
  const id = useId();
  return (
    <span className={cx(styles["badge"], tone === "accent" && styles["accent"], tone === "alert" && styles["alert"])} title={description} {...(description === undefined ? {} : { "aria-describedby": id })}>
      {children}
      {description !== undefined && (
        <span id={id} className={styles["description"]}>
          {description}
        </span>
      )}
    </span>
  );
}
