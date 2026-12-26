import { cx } from "../../cx";
import { fmt, niceScale, steppedIndices } from "./geometry";
import { ChartFrame, ChartTable, Readout, type ChartStateProps } from "./parts";
import { useInspect } from "./useInspect";
import styles from "./Chart.module.css";

export interface Bar {
  /** Category shown under the bar, already formatted (for example "Mon"). */
  readonly label: string;
  /** `null` means no measurement: no bar, and a dash where it would stand. 0 is a real value. */
  readonly value: number | null;
}

export interface BarChartProps extends ChartStateProps {
  /** Every chart shows its data table to everyone, in a closed section with this title («Data as a table»). */
  readonly tableLabel: string;
  /** Said under the chart until a value is chosen, and read to screen readers: how to read one («Tap the chart or use the arrow keys»). */
  readonly hintLabel: string;
  readonly bars: readonly Bar[];
  /** Summary read by screen readers, for example "Calories this week: above target on 2 days". */
  readonly label: string;
  readonly headers: { readonly category: string; readonly value: string };
  /** Text for a missing value in the data table. */
  readonly missingLabel: string;
  readonly formatValue?: (value: number) => string;
  /** A goal drawn as a dashed line across the bars (for example the daily limit); its label is also a row of the data table. */
  readonly reference?: { readonly value: number; readonly label: string };
}

const W = 360;
const H = 200;
const LEFT = 44;
const RIGHT = 12;
const TOP = 16;
const BOTTOM = 28;
const MAX_BAR = 28;
const MAX_LABELS = 8;
/** A zero is drawn as a thin stub so it is not mistaken for a missing value. */
const ZERO_STUB = 1.5;
const identity = (v: number) => String(v);

export function BarChart({ bars, label, headers, missingLabel, formatValue = identity, reference, hintLabel, status, loadingLabel, emptyLabel, tableLabel }: BarChartProps) {
  const measured = bars.flatMap((b) => (b.value !== null && Number.isFinite(b.value) ? [b.value] : []));
  const empty = measured.length === 0;
  // Bars always start at zero, so the scale always contains it.
  const scale = niceScale(Math.min(0, ...measured), Math.max(0, ...measured, reference?.value ?? 0));
  const plotW = W - LEFT - RIGHT;
  const band = plotW / Math.max(bars.length, 1);
  const barWidth = Math.min(band * 0.6, MAX_BAR);
  const py = (v: number) => TOP + (1 - (v - scale.min) / (scale.max - scale.min)) * (H - TOP - BOTTOM);
  const zeroY = py(0);
  const centre = (i: number) => LEFT + band * (i + 0.5);
  const labelled = new Set(steppedIndices(bars.length, MAX_LABELS));

  const inspect = useInspect(bars.map((_, i) => centre(i)), W);
  const picked = inspect.index === null ? null : (bars[inspect.index] ?? null);
  const readout = picked === null ? null : `${picked.label} · ${headers.value}: ${picked.value === null || !Number.isFinite(picked.value) ? missingLabel : formatValue(picked.value)}`;

  return (
    <ChartFrame status={status} empty={empty} loadingLabel={loadingLabel} emptyLabel={emptyLabel} skeleton={{ height: "12rem" }}>
      <figure className={styles["figure"]}>
        <svg className={cx(styles["svg"], styles["inspectable"])} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} {...inspect.svgProps}>
          {scale.ticks.map((t) => (
            <g key={t}>
              <line className={t === 0 ? styles["baseline"] : styles["grid"]} x1={LEFT} x2={W - RIGHT} y1={fmt(py(t))} y2={fmt(py(t))} />
              <text className={styles["tick"]} x={LEFT - 6} y={fmt(py(t))} textAnchor="end" dominantBaseline="middle">
                {formatValue(t)}
              </text>
            </g>
          ))}
          {bars.map((b, i) => {
            const value = b.value !== null && Number.isFinite(b.value) ? b.value : null;
            const top = value === null ? zeroY : py(value);
            const height = Math.max(Math.abs(zeroY - top), value === null ? 0 : ZERO_STUB);
            return (
              <g key={i}>
                {value === null ? (
                  <text className={styles["missing"]} x={fmt(centre(i))} y={fmt(zeroY - 4)} textAnchor="middle">
                    –
                  </text>
                ) : (
                  <rect className={cx(styles["bar"], inspect.index === i && styles["barPicked"])} x={fmt(centre(i) - barWidth / 2)} y={fmt(value < 0 ? zeroY : zeroY - height)} width={fmt(barWidth)} height={fmt(height)} rx={2} />
                )}
                {labelled.has(i) && (
                  <text className={styles["tick"]} x={fmt(centre(i))} y={H - 8} textAnchor="middle">
                    {b.label}
                  </text>
                )}
              </g>
            );
          })}
          {reference !== undefined && (
            <g>
              <line className={styles["reference"]} x1={LEFT} x2={W - RIGHT} y1={fmt(py(reference.value))} y2={fmt(py(reference.value))} />
              <text className={styles["referenceLabel"]} x={W - RIGHT} y={fmt(py(reference.value) - 4)} textAnchor="end">
                {reference.label}
              </text>
            </g>
          )}
          {inspect.index !== null && bars[inspect.index]?.value === null && (
            <line className={styles["cursor"]} x1={fmt(centre(inspect.index))} x2={fmt(centre(inspect.index))} y1={TOP} y2={zeroY} />
          )}
        </svg>
        <Readout id={inspect.readoutId} text={readout} hint={hintLabel} />
        <ChartTable
          tableLabel={tableLabel}
          caption={label}
          headers={[headers.category, headers.value]}
          rows={[...bars.map((b) => [b.label, b.value === null || !Number.isFinite(b.value) ? missingLabel : formatValue(b.value)]), ...(reference === undefined ? [] : [[reference.label, formatValue(reference.value)]])]}
        />
      </figure>
    </ChartFrame>
  );
}
