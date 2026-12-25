import type { ReactNode } from "react";
import { cx } from "../../cx";
import { Disclosure } from "../Disclosure";
import { Skeleton } from "../Skeleton";
import { VisuallyHidden } from "../VisuallyHidden";
import { fmt, linePath, runsOf } from "./geometry";
import styles from "./Chart.module.css";

/** Shapes and dashes that tell series apart without colour. The order matches the colour classes `s0` to `s3`. */
export const SERIES_STYLES = [
  { shape: "circle", dash: undefined },
  { shape: "square", dash: "6 4" },
  { shape: "diamond", dash: "2 4" },
  { shape: "triangle", dash: "8 3 2 3" },
] as const;

export const MAX_SERIES = SERIES_STYLES.length;
export type MarkerShape = (typeof SERIES_STYLES)[number]["shape"];

/** Marker half-size in SVG user units. */
const R = 3.5;

export function Marker({ shape, x, y }: { readonly shape: MarkerShape; readonly x: number; readonly y: number }) {
  switch (shape) {
    case "circle":
      return <circle className={styles["marker"]} cx={fmt(x)} cy={fmt(y)} r={R} />;
    case "square":
      return <rect className={styles["marker"]} x={fmt(x - R)} y={fmt(y - R)} width={2 * R} height={2 * R} />;
    case "diamond":
      return <polygon className={styles["marker"]} points={`${fmt(x)},${fmt(y - R - 1)} ${fmt(x + R + 1)},${fmt(y)} ${fmt(x)},${fmt(y + R + 1)} ${fmt(x - R - 1)},${fmt(y)}`} />;
    case "triangle":
      return <polygon className={styles["marker"]} points={`${fmt(x)},${fmt(y - R - 1)} ${fmt(x + R + 1)},${fmt(y + R)} ${fmt(x - R - 1)},${fmt(y + R)}`} />;
  }
}

/** The colour class of the n-th series. */
export function seriesClass(index: number): string | undefined {
  return styles[`s${index}`];
}

export interface RunItem {
  /** Position key on the x axis (a day number, or an index). */
  readonly at: number;
  readonly value: number | null;
}

/**
 * One series as lines and markers. A missing value ends a line, it is never drawn as 0.
 * An isolated point has no line to show it, so it is always marked; `allMarkers` marks every point, otherwise only the latest.
 */
export function SeriesRuns({ items, px, py, shape, dash, allMarkers }: {
  readonly items: readonly RunItem[];
  readonly px: (at: number) => number;
  readonly py: (value: number) => number;
  readonly shape: MarkerShape;
  readonly dash?: string | undefined;
  readonly allMarkers: boolean;
}) {
  const runs = runsOf(items);
  return runs.map((run) => {
    const pts = run.map((p) => ({ x: px(p.at), y: py(p.value) }));
    const end = pts.at(-1);
    const marked = allMarkers ? pts : end !== undefined && (run.length === 1 || run === runs.at(-1)) ? [end] : [];
    return (
      <g key={run[0]?.at}>
        {run.length > 1 && <path className={styles["line"]} d={linePath(pts)} strokeDasharray={dash} />}
        {marked.map((p) => (
          <Marker key={p.x} shape={shape} x={p.x} y={p.y} />
        ))}
      </g>
    );
  });
}

/** Legend entry: the same line style and marker as the series, then its name. */
export function LegendItem({ index, label }: { readonly index: number; readonly label: string }) {
  const style = SERIES_STYLES[index];
  if (style === undefined) return null;
  return (
    <li className={styles["legendItem"]}>
      <svg className={cx(styles["swatch"], seriesClass(index))} viewBox="0 0 24 12" aria-hidden="true">
        <line className={styles["line"]} x1="0" y1="6" x2="24" y2="6" strokeDasharray={style.dash} />
        <Marker shape={style.shape} x={12} y={6} />
      </svg>
      {label}
    </li>
  );
}

export interface ChartTableProps {
  readonly caption: string;
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
  /** Names a closed section that shows the table to everyone. Without it the table is there for screen readers only. */
  readonly tableLabel?: string | undefined;
}

/** The same data as text: always there for screen readers, and for everyone when the chart names its table. Never twice. */
export function ChartTable({ caption, headers, rows, tableLabel }: ChartTableProps) {
  const table = (
    <table className={tableLabel === undefined ? undefined : styles["table"]}>
      <caption>{caption}</caption>
      <thead>
        <tr>
          {headers.map((h, i) => (
            <th key={i} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r}>
            {row.map((cell, c) =>
              c === 0 ? (
                <th key={c} scope="row">
                  {cell}
                </th>
              ) : (
                <td key={c}>{cell}</td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
  if (tableLabel === undefined) return <VisuallyHidden as="div">{table}</VisuallyHidden>;
  return (
    <Disclosure flush title={tableLabel}>
      {table}
    </Disclosure>
  );
}

/** The line under a chart that says the value being read, or how to read one. Announced politely when it changes. */
export function Readout({ id, text, hint, tall = false }: { readonly id: string; readonly text: string | null; readonly hint: string; /** Room for two lines, so a reading that wraps (several series) does not push what is below it. */ readonly tall?: boolean }) {
  return (
    <p id={id} className={cx(styles["readout"], tall && styles["readoutTall"], text === null && styles["readoutHint"])} aria-live="polite">
      {text ?? hint}
    </p>
  );
}

export interface ChartStateProps {
  readonly status?: "ready" | "loading" | undefined;
  /** Spoken while loading. */
  readonly loadingLabel: string;
  /** Shown instead of the chart when there is nothing to draw. */
  readonly emptyLabel: string;
  /** Shows the data table to everyone, in a closed section with this title («Data as a table»); without it only screen readers get it. */
  readonly tableLabel?: string;
}

/** Loading and empty states shared by every chart; the drawing and its table go in `children`. */
export function ChartFrame({
  status = "ready", empty, loadingLabel, emptyLabel, skeleton, children,
}: ChartStateProps & { readonly empty: boolean; readonly skeleton: { readonly width?: string; readonly height: string; readonly circle?: boolean }; readonly children: ReactNode }) {
  if (status === "loading") {
    return (
      <div className={styles["state"]} role="status">
        <VisuallyHidden>{loadingLabel}</VisuallyHidden>
        <Skeleton {...skeleton} />
      </div>
    );
  }
  if (empty) return <p className={styles["empty"]}>{emptyLabel}</p>;
  return <>{children}</>;
}
