import type { NutriScoreGrade } from "@sinew/domain";
import { cx } from "../cx";
import styles from "./NutriScoreBadge.module.css";

export interface NutriScoreBadgeProps {
  readonly grade: NutriScoreGrade;
  /** The whole phrase for assistive technology, in the reader's language («Nutri-Score B»). The letter is also written on the badge: colour never carries the meaning alone. */
  readonly label: string;
  /** The letter was read from values that have been edited since: a trailing mark says it may be out of date. */
  readonly dated?: boolean;
  readonly size?: "s" | "m";
}

/** The Nutri-Score letter as a small coloured tile (green A to red E, never blue), with the letter written inside. */
export function NutriScoreBadge({ grade, label, dated = false, size = "s" }: NutriScoreBadgeProps) {
  return (
    <span role="img" aria-label={label} className={cx(styles["badge"], size === "m" && styles["large"])} data-grade={grade} data-dated={dated ? "true" : undefined}>
      <span aria-hidden="true" className={styles["letter"]}>
        {grade.toUpperCase()}
      </span>
      {dated && (
        <span aria-hidden="true" className={styles["mark"]}>
          *
        </span>
      )}
    </span>
  );
}
