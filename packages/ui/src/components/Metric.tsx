import type { ReactNode } from "react";
import { cx } from "../cx";
import styles from "./Metric.module.css";

export interface MetricProps {
  /** What the number is, as a short label in small capitals. */
  readonly label: string;
  /** The number, already formatted for the locale; `null` shows the missing mark, never a zero. */
  readonly value: string | null;
  /** The unit, smaller and in the secondary tone. */
  readonly unit?: string;
  /** Shown instead of the value when it is `null` (the default is a dash). */
  readonly missing?: string;
  /** A change or a comparison, at the end of the value line. */
  readonly trend?: ReactNode;
  /** One line under the value: provenance, basis, period. */
  readonly note?: ReactNode;
  /** `display` for the key figure of a screen (one per screen), `figure` for the tiles of a grid. */
  readonly size?: "display" | "figure";
}

/** A number as the main visual element: label, value with tabular digits, unit, and what it rests on. */
export function Metric({ label, value, unit, missing = "–", trend, note, size = "figure" }: MetricProps) {
  return (
    <div className={cx(styles["metric"], styles[size])}>
      <span className={styles["label"]}>{label}</span>
      <div className={styles["line"]}>
        <span className={styles["value"]}>
          {value ?? missing}
          {value !== null && unit !== undefined && <span className={styles["unit"]}> {unit}</span>}
        </span>
        {trend !== undefined && <span className={styles["trend"]}>{trend}</span>}
      </div>
      {note !== undefined && <div className={styles["note"]}>{note}</div>}
    </div>
  );
}

/** Small metrics side by side on one panel: two columns on a phone, four from a tablet up. */
export function MetricGrid({ children, label }: { readonly children: ReactNode; readonly label?: string }) {
  return (
    <div className={styles["grid"]} role="group" aria-label={label}>
      {children}
    </div>
  );
}

export interface FactsProps {
  readonly items: readonly { readonly label: ReactNode; readonly value: ReactNode }[];
}

/** Label and value pairs: labels at the start, values at the end with tabular digits, one pair per line. */
export function Facts({ items }: FactsProps) {
  return (
    <dl className={styles["facts"]}>
      {items.map((item, index) => (
        <div key={index} className={styles["fact"]}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
