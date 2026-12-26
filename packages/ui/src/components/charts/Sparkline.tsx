import { cx } from "../../cx";
import { fmt } from "./geometry";
import { ChartFrame, ChartTable, SeriesRuns, seriesClass, type ChartStateProps } from "./parts";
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
  /**
   * The raw readings behind a smoothed line, as small quiet dots on the same days (same length as `points`): a weight and its moving
   * average. They share the scale and get a column of their own in the data table.
   */
  readonly scatter?: { readonly points: readonly SparkPoint[]; readonly header: string };
  /** Fills the width of its panel (a card of a phone) instead of the small size of a row. */
  readonly wide?: boolean;
}

const SIZES = { compact: { w: 120, h: 32 }, wide: { w: 240, h: 56 } } as const;
const PAD = 4;
const DOT_R = 1.6;
const identity = (v: number) => String(v);

/** A small trend line with no axes: the shape of the series, and its latest point. */
export function Sparkline({ points, label, headers, missingLabel, formatValue = identity, scatter, wide = false, status, loadingLabel, emptyLabel }: SparklineProps) {
  const { w: W, h: H } = SIZES[wide ? "wide" : "compact"];
  const known = (v: number | null): v is number => v !== null && Number.isFinite(v);
  const dots = scatter?.points ?? [];
  const measured = [...points, ...dots].flatMap((p) => (known(p.value) ? [p.value] : []));
  const low = Math.min(...measured);
  const high = Math.max(...measured);
  const px = (i: number) => (points.length === 1 ? W / 2 : PAD + (i / (points.length - 1)) * (W - 2 * PAD));
  const py = (v: number) => (high === low ? H / 2 : H - PAD - ((v - low) / (high - low)) * (H - 2 * PAD));
  const items = points.map((p, i) => ({ at: i, value: known(p.value) ? p.value : null }));
  const text = (v: number | null): string => (known(v) ? formatValue(v) : missingLabel);

  return (
    <ChartFrame status={status} empty={measured.length === 0} loadingLabel={loadingLabel} emptyLabel={emptyLabel} skeleton={{ height: wide ? "3.5rem" : "2rem" }}>
      <figure className={cx(styles["figure"], wide ? styles["wide"] : styles["compact"])}>
        <svg className={cx(styles["svg"], seriesClass(0))} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
          {dots.map((p, i) => (known(p.value) ? <circle key={i} className={styles["scatter"]} cx={fmt(px(i))} cy={fmt(py(p.value))} r={DOT_R} /> : null))}
          <SeriesRuns items={items} px={px} py={py} shape="circle" allMarkers={false} />
        </svg>
        <ChartTable
          caption={label}
          headers={scatter === undefined ? [headers.point, headers.value] : [headers.point, headers.value, scatter.header]}
          rows={points.map((p, i) => (scatter === undefined ? [p.label, text(p.value)] : [p.label, text(p.value), text(dots[i]?.value ?? null)]))}
        />
      </figure>
    </ChartFrame>
  );
}
