import { useId, type ReactNode } from "react";
import { fmt } from "./geometry";
import { ChartFrame, ChartTable, type ChartStateProps } from "./parts";
import styles from "./Chart.module.css";

export interface Zone {
  readonly id: string;
  /** For example "Z2 Endurance". */
  readonly label: string;
  /** Time or share spent in the zone; `null` or 0 means none, and the zone takes no room in the bar. */
  readonly value: number | null;
  /** The amount as text, already formatted (for example "42 min"). It is the only place the amount is written. */
  readonly valueText: string;
}

export interface ZoneBarProps extends ChartStateProps {
  /** Up to seven zones, from the lightest effort to the hardest. */
  readonly zones: readonly Zone[];
  /** Summary read by screen readers, for example "Time in heart rate zones: mostly zone 2". */
  readonly label: string;
  readonly headers: { readonly zone: string; readonly value: string };
}

const W = 360;
const H = 28;
const TILE = 6;
const CORNER = 6;

/** One fill per zone: a colour and a texture, so zones stay apart without colour. */
const TEXTURES: readonly ReactNode[] = [
  null,
  <path key="diag" className={styles["mark"]} d="M0 6 L6 0 M-1 1 L1 -1 M5 7 L7 5" />,
  <circle key="dots" className={styles["dot"]} cx={3} cy={3} r={1.2} />,
  <path key="cross" className={styles["mark"]} d="M0 3 H6 M3 0 V6" />,
  <path key="horizontal" className={styles["mark"]} d="M0 3 H6" />,
  <path key="vertical" className={styles["mark"]} d="M3 0 V6" />,
  <path key="back" className={styles["mark"]} d="M0 0 L6 6 M-1 5 L1 7 M5 -1 L7 1" />,
];

export const MAX_ZONES = TEXTURES.length;

/** Distribution over intensity zones: a single bar split in proportion, with a legend that carries the amounts. */
export function ZoneBar({ zones, label, headers, status, loadingLabel, emptyLabel }: ZoneBarProps) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const shown = zones.slice(0, MAX_ZONES);
  const amount = (z: Zone) => (z.value !== null && Number.isFinite(z.value) && z.value > 0 ? z.value : 0);
  const total = shown.reduce((sum, z) => sum + amount(z), 0);

  let cursor = 0;
  const segments = shown.flatMap((z, index) => {
    if (amount(z) === 0) return [];
    const width = (amount(z) / total) * W;
    const segment = { z, index, x: cursor, width };
    cursor += width;
    return [segment];
  });

  return (
    <ChartFrame status={status} empty={segments.length === 0} loadingLabel={loadingLabel} emptyLabel={emptyLabel} skeleton={{ height: "3.5rem" }}>
      <figure className={styles["figure"]}>
        <svg className={styles["svg"]} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} focusable="false">
          <defs>
            {shown.map((z, index) => (
              <pattern key={z.id} id={`${id}-${index}`} className={styles[`z${index}`]} width={TILE} height={TILE} patternUnits="userSpaceOnUse">
                <rect className={styles["patternBase"]} width={TILE} height={TILE} />
                {TEXTURES[index]}
              </pattern>
            ))}
            <clipPath id={`${id}-clip`}>
              <rect width={W} height={H} rx={CORNER} />
            </clipPath>
          </defs>
          <g clipPath={`url(#${id}-clip)`}>
            {segments.map(({ z, index, x, width }) => (
              <rect key={z.id} x={fmt(x)} width={fmt(width)} height={H} fill={`url(#${id}-${index})`} />
            ))}
          </g>
        </svg>
        <ul className={styles["legend"]} aria-hidden="true">
          {shown.map((z, index) => (
            <li key={z.id} className={styles["legendItem"]}>
              <svg className={styles["zoneSwatch"]} viewBox={`0 0 ${TILE * 2} ${TILE * 2}`} focusable="false">
                <rect width={TILE * 2} height={TILE * 2} rx={2} fill={`url(#${id}-${index})`} />
              </svg>
              <span>{z.label}</span>
              <span className={styles["zoneValue"]}>{z.valueText}</span>
            </li>
          ))}
        </ul>
        <ChartTable caption={label} headers={[headers.zone, headers.value]} rows={shown.map((z) => [z.label, z.valueText])} />
      </figure>
    </ChartFrame>
  );
}
