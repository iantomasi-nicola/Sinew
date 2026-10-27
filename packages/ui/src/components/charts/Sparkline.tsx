import { cx } from "../../cx";
import { linePath, runsOf } from "./geometry";
import { ChartFrame, ChartTable, Marker, seriesClass, type ChartStateProps } from "./parts";
import styles from "./Chart.module.css";

export interface SparkPoint {
  /** Text for the data table, for example the date. */
  readonly label: string;
  /** `null` means no measurement: the line breaks there. */
  readonly value: number | null;
}

export interface SparklineProps extends ChartStateProps {
  readonly points: readonly SparkPoint[];
  /** Summary read by screen readers, for example "Resting heart rate, last 14 days: steady around 52". */
  readonly label: string;
  readonly headers: { readonly point: string; readonly value: string };
  /** Text for a missing value in the data table. */
  readonly missingLabel: string;
  readonly formatValue?: (value: number) => string;
}

const W = 120;
const H = 32;
const PAD = 4;
const identity = (v: number) => String(v);

/** A small trend line with no axes: the shape of the series, and its latest point. */
export function Sparkline({ points, label, headers, missingLabel, formatValue = identity, status, loadingLabel, emptyLabel }: SparklineProps) {
  const measured = points.flatMap((p) => (p.value !== null && Number.isFinite(p.value) ? [p.value] : []));
  const low = Math.min(...measured);
  const high = Math.max(...measured);
  const px = (i: number) => (points.length === 1 ? W / 2 : PAD + (i / (points.length - 1)) * (W - 2 * PAD));
  const py = (v: number) => (high === low ? H / 2 : H - PAD - ((v - low) / (high - low)) * (H - 2 * PAD));
  const items = points.map((p, i) => ({ i, value: p.value !== null && Number.isFinite(p.value) ? p.value : null }));
  const runs = runsOf(items);

  return (
    <ChartFrame status={status} empty={measured.length === 0} loadingLabel={loadingLabel} emptyLabel={emptyLabel} skeleton={{ height: "2rem" }}>
      <figure className={cx(styles["figure"], styles["compact"])}>
        <svg className={cx(styles["svg"], seriesClass(0))} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} focusable="false">
          {runs.map((run) => {
            const pts = run.map((p) => ({ x: px(p.i), y: py(p.value) }));
            const end = pts.at(-1);
            const marked = run.length === 1 || run === runs.at(-1);
            return (
              <g key={run[0]?.i}>
                {run.length > 1 && <path className={styles["line"]} d={linePath(pts)} />}
                {/* An isolated point has no line to show it, and the latest point is always marked. */}
                {marked && end !== undefined && <Marker shape="circle" x={end.x} y={end.y} />}
              </g>
            );
          })}
        </svg>
        <ChartTable
          caption={label}
          headers={[headers.point, headers.value]}
          rows={points.map((p) => [p.label, p.value === null || !Number.isFinite(p.value) ? missingLabel : formatValue(p.value)])}
        />
      </figure>
    </ChartFrame>
  );
}
