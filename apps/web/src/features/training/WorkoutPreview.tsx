import type { PreviewBar, StepPath } from "@sinew/domain";
import { clock } from "./editor";
import styles from "./WorkoutPreview.module.css";

const W = 600;
const H = 120;
const TOP = 6;

export interface WorkoutPreviewProps {
  readonly bars: readonly PreviewBar[];
  /** Indexes (in `bars`) of the bars of the selected step; with a selection the others are dimmed. */
  readonly selected: ReadonlySet<number>;
  /** `strength`: each set is a block of its own, set apart; `endurance`: a continuous profile of intensity over time. */
  readonly style: "endurance" | "strength";
  /** Summary read by assistive technology; the steps and the explanation beside it carry the same content as text. */
  readonly label: string;
  readonly onSelect: (path: StepPath) => void;
}

/**
 * The shape of a workout over time: one bar per piece, as wide as it lasts and as tall as it is hard (zones, percentages and RPE share one
 * 0..1 scale from the domain), rests low. A tap on a bar selects its step. The bars are a drawing; the step list is the keyboard way to the same.
 */
export function WorkoutPreview({ bars, selected, style, label, onSelect }: WorkoutPreviewProps) {
  const last = bars[bars.length - 1];
  const total = last === undefined ? 0 : last.startSeconds + last.durationSeconds;
  if (total <= 0) return null;
  const dimmed = selected.size > 0;
  return (
    <figure className={styles["figure"]}>
      <svg className={styles["svg"]} viewBox={`0 0 ${String(W)} ${String(H)}`} role="img" aria-label={label} preserveAspectRatio="none" data-style={style}>
        <line className={styles["baseline"]} x1={0} x2={W} y1={H - 0.5} y2={H - 0.5} />
        {bars.map((bar, index) => {
          const height = Math.max(bar.height * (H - TOP), 2);
          const x = (bar.startSeconds / total) * W;
          const width = Math.max((bar.durationSeconds / total) * W, 0.75);
          return (
            <rect
              key={index}
              className={styles["bar"]}
              data-role={bar.role}
              data-dim={(dimmed && !selected.has(index)) || undefined}
              x={x.toFixed(2)}
              y={(H - height).toFixed(2)}
              width={width.toFixed(2)}
              height={height.toFixed(2)}
              onClick={() => onSelect(bar.path)}
            >
              <title>{bar.label ?? ""}</title>
            </rect>
          );
        })}
      </svg>
      <figcaption className={styles["axis"]}>
        <span>0:00</span>
        <span>{clock(total)}</span>
      </figcaption>
    </figure>
  );
}
