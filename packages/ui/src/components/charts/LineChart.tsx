import { cx } from "../../cx";
import { fmt, isoDayNumber, niceScale, spreadIndices } from "./geometry";
import { ChartFrame, ChartTable, LegendItem, MAX_SERIES, Marker, Readout, SERIES_STYLES, SeriesRuns, seriesClass, type ChartStateProps } from "./parts";
import { useInspect } from "./useInspect";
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
  /**
   * Draw one line through the measured points, skipping the days without a measurement (a weight taken every few days).
   * The table still lists those days as missing and nothing is ever drawn as 0. Default: a missing value breaks the line.
   */
  readonly connectGaps?: boolean;
}

export interface LineChartProps extends ChartStateProps {
  /** Every chart shows its data table to everyone, in a closed section with this title («Data as a table»). */
  readonly tableLabel: string;
  /** Said under the chart until a value is chosen, and read to screen readers: how to read one («Tap the chart or use the arrow keys»). */
  readonly hintLabel: string;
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
  readonly connect: boolean;
}

const identity = (v: number) => String(v);
const isoText = (iso: string) => iso;

export function LineChart({ series, label, xHeader, missingLabel, formatX = isoText, formatY = identity, hintLabel, status, loadingLabel, emptyLabel, tableLabel }: LineChartProps) {
  const prepared: Prepared[] = series.slice(0, MAX_SERIES).map((s) => {
    const byDay = new Map<number, { x: string; value: number | null }>();
    for (const p of s.points) {
      const day = isoDayNumber(p.x);
      if (day !== null) byDay.set(day, { x: p.x, value: p.y !== null && Number.isFinite(p.y) ? p.y : null });
    }
    return { id: s.id, label: s.label, byDay, connect: s.connectGaps === true };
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

  const inspect = useInspect(days.map(px), W);
  const picked = inspect.index === null ? null : (days[inspect.index] ?? null);
  const readout =
    picked === null
      ? null
      : `${formatX(textOf(picked))} · ${prepared
          .map((s) => {
            const v = s.byDay.get(picked)?.value;
            const text = v === undefined || v === null ? missingLabel : formatY(v);
            return prepared.length > 1 ? `${s.label}: ${text}` : text;
          })
          .join(" · ")}`;

  const rows = days.map((day) => [formatX(textOf(day)), ...prepared.map((s) => {
    const v = s.byDay.get(day)?.value;
    return v === undefined || v === null ? missingLabel : formatY(v);
  })]);

  return (
    <ChartFrame status={status} empty={empty} loadingLabel={loadingLabel} emptyLabel={emptyLabel} skeleton={{ height: "12rem" }}>
      <figure className={styles["figure"]}>
        <svg className={cx(styles["svg"], styles["inspectable"])} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} {...inspect.svgProps}>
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
            const all = [...s.byDay.entries()].sort(([a], [b]) => a - b).map(([day, p]) => ({ at: day, value: p.value }));
            const items = s.connect ? all.filter((p) => p.value !== null) : all;
            return (
              <g key={s.id} className={seriesClass(index)}>
                <SeriesRuns items={items} px={px} py={py} shape={style.shape} dash={style.dash} allMarkers={items.length <= MARKERS_UP_TO} />
              </g>
            );
          })}
          {picked !== null && (
            <g className={styles["picked"]}>
              <line className={styles["cursor"]} x1={fmt(px(picked))} x2={fmt(px(picked))} y1={TOP} y2={H - BOTTOM} />
              {prepared.map((s, index) => {
                const v = s.byDay.get(picked)?.value;
                const style = SERIES_STYLES[index];
                return v === undefined || v === null || style === undefined ? null : (
                  <g key={s.id} className={seriesClass(index)}>
                    <circle className={styles["halo"]} cx={fmt(px(picked))} cy={fmt(py(v))} r={7} />
                    <Marker shape={style.shape} x={px(picked)} y={py(v)} />
                  </g>
                );
              })}
            </g>
          )}
        </svg>
        <Readout id={inspect.readoutId} text={readout} hint={hintLabel} tall={prepared.length > 1} />
        {prepared.length > 1 && (
          <ul className={styles["legend"]} aria-hidden="true">
            {prepared.map((s, i) => (
              <LegendItem key={s.id} index={i} label={s.label} />
            ))}
          </ul>
        )}
        <ChartTable tableLabel={tableLabel} caption={label} headers={[xHeader, ...prepared.map((s) => s.label)]} rows={rows} />
      </figure>
    </ChartFrame>
  );
}
