import { useId, type CSSProperties } from "react";
import { cx } from "../cx";
import styles from "./SegmentedControl.module.css";

export interface Segment<T extends string> {
  readonly value: T;
  readonly label: string;
  /** A colour shown as a dot before the label (a palette, a category): it only decorates, the label still names the choice. */
  readonly swatch?: string;
}

export interface SegmentedControlProps<T extends string> {
  /** Names the choice for assistive technology (for example «Periodo»). */
  readonly label: string;
  readonly options: readonly Segment<T>[];
  readonly value: T | null;
  readonly onChange: (value: T) => void;
  /** `fill`: the segments share the full width in equal columns (a sheet: four meals, three modes), instead of being as wide as their words. `row`: the same for short labels (a number of weeks): one row of equal columns, wrapping to a second line only when the words no longer fit. */
  readonly layout?: "fit" | "fill" | "row";
}

/**
 * One choice among a few (period, view, mode). Native radios underneath: arrows move the choice, Tab leaves the group,
 * and screen readers announce «n of m». Segments keep an 8 px gap so neighbours never touch.
 */
export function SegmentedControl<T extends string>({ label, options, value, onChange, layout = "fit" }: SegmentedControlProps<T>) {
  const name = useId();
  return (
    <div className={cx(styles["track"], layout === "fill" && styles["fill"], layout === "row" && styles["row"])} role="radiogroup" aria-label={label} data-count={layout === "fill" ? options.length : undefined}>
      {options.map((option) => (
        <label key={option.value} className={styles["segment"]}>
          <input className={styles["radio"]} type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
          {option.swatch !== undefined && <span className={styles["swatch"]} style={{ "--swatch": option.swatch } as CSSProperties} aria-hidden="true" />}
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  );
}
