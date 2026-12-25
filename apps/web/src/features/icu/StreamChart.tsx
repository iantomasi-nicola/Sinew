import type { Series } from "@sinew/domain";
import styles from "./Connected.module.css";

const W = 600;
const H = 120;
const PAD = 4;

/** Path of the series: a gap (null) breaks the line, it never drops to zero. */
export function linePath(values: Series, min: number, max: number): string {
  const n = values.length;
  const span = max > min ? max - min : 1;
  let d = "";
  let pen = false;
  for (let i = 0; i < n; i += 1) {
    const v = values[i];
    if (v === null || v === undefined) {
      pen = false;
      continue;
    }
    const x = n === 1 ? W / 2 : PAD + (i / (n - 1)) * (W - 2 * PAD);
    const y = PAD + (1 - (v - min) / span) * (H - 2 * PAD);
    d += `${pen ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = true;
  }
  return d;
}

export interface StreamChartProps {
  readonly name: string;
  readonly values: Series;
  readonly format: (value: number) => string;
  /** The text under the chart on the right: the unit. */
  readonly unit: string;
  readonly label: string;
  readonly rangeText: string;
  readonly missing: string;
}

/** One stream as a line over the session; the numbers are in the text under it, the drawing is only the shape. */
export function StreamChart({ name, values, unit, label, rangeText, missing }: StreamChartProps) {
  const known = values.filter((v): v is number => v !== null);
  const empty = known.length === 0;
  const min = empty ? 0 : known.reduce((a, b) => (b < a ? b : a));
  const max = empty ? 0 : known.reduce((a, b) => (b > a ? b : a));
  return (
    <figure className={styles["figure"]}>
      <figcaption className={styles["caption"]}>
        <span>{name}</span>
        <span className={styles["range"]}>{empty ? missing : `${rangeText} ${unit}`}</span>
      </figcaption>
      <svg className={styles["svg"]} viewBox={`0 0 ${String(W)} ${String(H)}`} role="img" aria-label={empty ? `${name}: ${missing}` : label} preserveAspectRatio="none">
        <line className={styles["baseline"]} x1={0} x2={W} y1={H - 0.5} y2={H - 0.5} />
        {!empty && <path className={styles["line"]} d={linePath(values, min, max)} />}
      </svg>
    </figure>
  );
}
