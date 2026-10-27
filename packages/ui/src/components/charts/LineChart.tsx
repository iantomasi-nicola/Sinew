import { cx } from "../../cx";
import { fmt, isoDayNumber, linePath, niceScale, runsOf, spreadIndices } from "./geometry";
import { ChartFrame, ChartTable, LegendItem, MAX_SERIES, Marker, SERIES_STYLES, seriesClass, type ChartStateProps } from "./parts";
import styles from "./Chart.module.css";

export interface LinePoint {
  /** Calendar date, `YYYY-MM-DD`. A point with another format is not drawn. */
  readonly x: string;
  /** `null` means no measurement: the line breaks there, it never drops to 0. */
  readonly y: number | null;
}

export interface LineSeries {
  readonly id: string;
  readonly label: string;
  readonly points: readonly LinePoint[];
}

export interface LineChartProps extends ChartStateProps {
  /** Up to four series; further ones are ignored. */
  readonly series: readonly LineSeries[];
  /** Summary read by screen readers, for example "Weight, last 30 days: from 72.4 to 71.8 kg". */
  readonly label: string;
  /** Header of the date column of the data table. */
  readonly xHeader: string;
  /** Text for a missing value in the data table. */
  readonly missingLabel: string;
  readonly formatX?: (iso: string) => string;
  readonly formatY?: (value: number) => string;
}

// Drawing area inside the 360 x 200 viewBox: room on the left for the y labels, on the bottom for the dates.
const W = 360;
const H = 200;
const LEFT = 44;
const RIGHT = 12;
const TOP = 12;
const BOTTOM = 28;
const INSET = 6;
const MARKERS_UP_TO = 16;
const X_TICKS = 4;

interface Prepared {
  readonly id: string;
  readonly label: string;
  readonly byDay: ReadonlyMap<number, { readonly x: string; readonly value: number | null }>;
}

const identity = (v: number) => String(v);
const isoText = (iso: string) => iso;

export function LineChart({ series, label, xHeader, missingLabel, formatX = isoText, formatY = identity, status, loadingLabel, emptyLabel }: LineChartProps) {
  const prepared: Prepared[] = series.slice(0, MAX_SERIES).map((s) => {
    const byDay = new Map<number, { x: string; value: number | null }>();
    for (const p of s.points) {
      const day = isoDayNumber(p.x);
      if (day !== null) byDay.set(day, { x: p.x, value: p.y !== null && Number.isFinite(p.y) ? p.y : null });
    }
    return { id: s.id, label: s.label, byDay };
  });
  const days = [...new Set(prepared.flatMap((s) => [...s.byDay.keys()]))].sort((a, b) => a - b);
  const values = prepared.flatMap((s) => [...s.byDay.values()].flatMap((p) => (p.value === null ? [] : [p.value])));
  const empty = values.length === 0;

  const scale = niceScale(empty ? 0 : Math.min(...values), empty ? 1 : Math.max(...values));
  const x0 = LEFT + INSET;
  const x1 = W - RIGHT - INSET;
  const firstDay = days[0] ?? 0;
  const lastDay = days[days.length - 1] ?? 0;
  const px = (day: number) => (lastDay === firstDay ? (x0 + x1) / 2 : x0 + ((day - firstDay) / (lastDay - firstDay)) * (x1 - x0));
  const py = (v: number) => TOP + (1 - (v - scale.min) / (scale.max - scale.min)) * (H - TOP - BOTTOM);
  const tickDays = spreadIndices(days.length, X_TICKS).map((i) => days[i] ?? 0);
  const textOf = (day: number) => prepared.map((s) => s.byDay.get(day)?.x).find((x) => x !== undefined) ?? "";

  const rows = days.map((day) => [formatX(textOf(day)), ...prepared.map((s) => {
    const v = s.byDay.get(day)?.value;
    return v === undefined || v === null ? missingLabel : formatY(v);
  })]);

  return (
    <ChartFrame status={status} empty={empty} loadingLabel={loadingLabel} emptyLabel={emptyLabel} skeleton={{ height: "12rem" }}>
      <figure className={styles["figure"]}>
        <svg className={styles["svg"]} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} focusable="false">
          {scale.ticks.map((t) => (
            <g key={t}>
              <line className={t === scale.min ? styles["baseline"] : styles["grid"]} x1={LEFT} x2={W - RIGHT} y1={fmt(py(t))} y2={fmt(py(t))} />
              <text className={styles["tick"]} x={LEFT - 6} y={fmt(py(t))} textAnchor="end" dominantBaseline="middle">
                {formatY(t)}
              </text>
            </g>
          ))}
          {tickDays.map((day, i) => (
            <text
              key={day}
              className={styles["tick"]}
              x={fmt(px(day))}
              y={H - 8}
              textAnchor={tickDays.length === 1 ? "middle" : i === 0 ? "start" : i === tickDays.length - 1 ? "end" : "middle"}
            >
              {formatX(textOf(day))}
            </text>
          ))}
          {prepared.map((s, index) => {
            const style = SERIES_STYLES[index];
            if (style === undefined) return null;
            const items = [...s.byDay.entries()].sort(([a], [b]) => a - b).map(([day, p]) => ({ day, value: p.value }));
            const showAll = items.filter((p) => p.value !== null).length <= MARKERS_UP_TO;
            return (
              <g key={s.id} className={cx(seriesClass(index))}>
                {runsOf(items).map((run) => {
                  const pts = run.map((p) => ({ x: px(p.day), y: py(p.value) }));
                  return (
                    <g key={run[0]?.day}>
                      {run.length > 1 && <path className={styles["line"]} d={linePath(pts)} strokeDasharray={style.dash} />}
                      {(showAll || run.length === 1) && pts.map((p, i) => <Marker key={run[i]?.day} shape={style.shape} x={p.x} y={p.y} />)}
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
        {prepared.length > 1 && (
          <ul className={styles["legend"]} aria-hidden="true">
            {prepared.map((s, i) => (
              <LegendItem key={s.id} index={i} label={s.label} />
            ))}
          </ul>
        )}
        <ChartTable caption={label} headers={[xHeader, ...prepared.map((s) => s.label)]} rows={rows} />
      </figure>
    </ChartFrame>
  );
}
