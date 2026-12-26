import type { CSSProperties } from "react";
import { cx } from "../../cx";
import { Skeleton } from "../Skeleton";
import { VisuallyHidden } from "../VisuallyHidden";
import { ChartTable } from "./parts";
import styles from "./Ring.module.css";

export interface RingProps {
  /** Progress so far; `null` means not measured yet, which is different from 0. */
  readonly value: number | null;
  /** The target the ring measures against; must be above zero. */
  readonly goal: number;
  /** Summary read by screen readers, for example "Protein: 96 of 140 g". */
  readonly label: string;
  /** The one visible figure, in the middle of the ring, already formatted. */
  readonly valueText: string;
  /** A short word under the figure, for example the unit. */
  readonly caption?: string;
  /** Rows of the data table, for example the goal and the amount reached. */
  readonly rows: readonly { readonly label: string; readonly value: string }[];
  readonly headers: { readonly metric: string; readonly value: string };
  readonly status?: "ready" | "loading";
  readonly loadingLabel: string;
  /** Diameter as a CSS length, `8rem` by default. */
  readonly size?: string;
}

const RADIUS = 42;
/** The arc is drawn with `pathLength` 100, so the dash lengths read as percentages. */
const FULL = 100;
/** Past the goal the arc is a ring of dashes: the shape says "over", not only the colour. */
const OVER_DASHES = "6 3";

/** Progress toward a goal. The ring is a drawing; the number is written once, in the middle. */
export function Ring({ value, goal, label, valueText, caption, rows, headers, status = "ready", loadingLabel, size }: RingProps) {
  const dynamic = size === undefined ? undefined : ({ "--ring-size": size } as CSSProperties);
  if (status === "loading") {
    return (
      <div className={styles["ring"]} style={dynamic} role="status">
        <VisuallyHidden>{loadingLabel}</VisuallyHidden>
        <Skeleton width="100%" height="100%" circle />
      </div>
    );
  }
  const valid = value !== null && Number.isFinite(value) && Number.isFinite(goal) && goal > 0;
  const share = valid ? Math.max(0, value) / goal : 0;
  const over = share > 1;
  const percent = Math.min(share, 1) * FULL;

  return (
    <figure className={styles["figure"]}>
      <div className={styles["ring"]} style={dynamic}>
        <svg className={styles["svg"]} viewBox="0 0 100 100" role="img" aria-label={label}>
          <circle className={styles["track"]} cx="50" cy="50" r={RADIUS} pathLength={FULL} transform="rotate(-90 50 50)" />
          {valid && percent > 0 && (
            <circle
              className={cx(styles["arc"], over && styles["over"])}
              cx="50"
              cy="50"
              r={RADIUS}
              pathLength={FULL}
              strokeDasharray={over ? OVER_DASHES : `${percent} ${FULL - percent}`}
              transform="rotate(-90 50 50)"
            />
          )}
        </svg>
        <div className={styles["centre"]} aria-hidden="true">
          <span className={styles["value"]}>{valueText}</span>
          {caption !== undefined && <span className={styles["caption"]}>{caption}</span>}
        </div>
      </div>
      <ChartTable caption={label} headers={[headers.metric, headers.value]} rows={rows.map((r) => [r.label, r.value])} />
    </figure>
  );
}
