import { useId, type CSSProperties } from "react";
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
}

/**
 * One choice among a few (period, view, mode). Native radios underneath: arrows move the choice, Tab leaves the group,
 * and screen readers announce «n of m». Segments keep an 8 px gap so neighbours never touch.
 */
export function SegmentedControl<T extends string>({ label, options, value, onChange }: SegmentedControlProps<T>) {
  const name = useId();
  return (
    <div className={styles["track"]} role="radiogroup" aria-label={label}>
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
