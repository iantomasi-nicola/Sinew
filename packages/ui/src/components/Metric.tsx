import { useState, type ReactNode } from "react";
import { cx } from "../cx";
import styles from "./Metric.module.css";

export interface MetricProps {
  /** What the number is, as a short label in small capitals; left out when the panel's own heading already names it. */
  readonly label?: string;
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
  /** In a `MetricGrid`, takes the whole row (the key figure of a panel, or the odd one out) instead of one column. */
  readonly wide?: boolean;
  /** A running clock: it changes by itself every second, so it never animates (a figure that fades each second cannot be read). */
  readonly ticking?: boolean;
}

/** How many times a value has changed since it was first drawn: 0 when the page opens, so only a change on screen is animated. */
function useChanges(value: string | null): number {
  const [seen, setSeen] = useState({ value, changes: 0 });
  if (seen.value !== value) setSeen({ value, changes: seen.changes + 1 });
  return seen.changes;
}

/** A number as the main visual element: label, value with tabular digits, unit, and what it rests on (a term and its description). */
export function Metric({ label, value, unit, missing = "–", trend, note, size = "figure", wide = false, ticking = false }: MetricProps) {
  const changes = useChanges(ticking ? null : value);
  const body = (
    <>
      <span className={styles["line"]}>
        <span key={changes} className={cx(styles["value"], changes > 0 && styles["changed"])}>
          {value ?? missing}
          {value !== null && unit !== undefined && <span className={styles["unit"]}> {unit}</span>}
        </span>
        {trend !== undefined && <span className={styles["trend"]}>{trend}</span>}
      </span>
      {note !== undefined && <span className={styles["note"]}>{note}</span>}
    </>
  );
  if (label === undefined) return <div className={cx(styles["metric"], styles["body"], styles[size], wide && styles["wide"])}>{body}</div>;
  return (
    <dl className={cx(styles["metric"], styles[size], wide && styles["wide"])}>
      <dt className={styles["label"]}>{label}</dt>
      <dd className={styles["body"]}>{body}</dd>
    </dl>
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
  readonly items: readonly { readonly label: ReactNode; readonly value: ReactNode; /** A second, quieter line under the value (a limit, a unit): the value stays alone on its line, so the tiles line up. */ readonly note?: ReactNode }[];
  /** `rows`: label and value on one line (the default). `grid`: tiles with the label small above and the value in front, two columns on a phone. */
  readonly layout?: "rows" | "grid";
}

/** Label and value pairs: labels at the start, values at the end with tabular digits, one pair per line. */
export function Facts({ items, layout = "rows" }: FactsProps) {
  return (
    <dl className={cx(styles["facts"], layout === "grid" && styles["factsGrid"])}>
      {items.map((item, index) => (
        <div key={index} className={styles["fact"]}>
          <dt>{item.label}</dt>
          <dd>
            {item.value}
            {item.note !== undefined && <span className={styles["factNote"]}>{item.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
