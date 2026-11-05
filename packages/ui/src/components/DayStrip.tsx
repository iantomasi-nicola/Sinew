import { useId } from "react";
import { cx } from "../cx";
import { IconButton } from "./Button";
import styles from "./DayStrip.module.css";

export interface DayStripDay {
  /** What the choice hands back (a date). */
  readonly value: string;
  /** The whole name, read aloud («lun 2 nov»). */
  readonly label: string;
  /** The short weekday shown above the number. */
  readonly weekday: string;
  /** The day number. */
  readonly day: string;
  /** A day that cannot be chosen (the one the item is already on). */
  readonly disabled?: boolean;
  /** One short word under the number («qui»), never the only way to tell a state. */
  readonly note?: string;
}

export interface DayStripProps {
  /** Names the choice («To which day»). */
  readonly label: string;
  readonly days: readonly DayStripDay[];
  readonly value: string | null;
  readonly onChange: (value: string) => void;
  /** The range the strip shows («2 nov – 8 nov»). */
  readonly range: string;
  readonly previousLabel: string;
  readonly nextLabel: string;
  /** Asked to show the week before (-1) or after (1): any day is reachable, no calendar widget needed. */
  readonly onPage: (step: -1 | 1) => void;
}

/**
 * Choose one day among the seven of a week, with a week at a time arrows. Native radios underneath (arrows move the choice,
 * «n of m» is read aloud); the chosen day is drawn with tone AND weight, so it never rests on hue alone. It replaces the
 * native date picker where the day is near (moving a workout, copying a day): fewer taps and the same look in every browser.
 */
export function DayStrip({ label, days, value, onChange, range, previousLabel, nextLabel, onPage }: DayStripProps) {
  const name = useId();
  const legend = useId();
  return (
    <div className={styles["strip"]}>
      <div className={styles["bar"]}>
        <span id={legend} className={styles["legend"]}>
          {label}
        </span>
        <div className={styles["pager"]}>
          <IconButton label={previousLabel} onClick={() => onPage(-1)}>
            <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 5l-5 5 5 5" />
            </svg>
          </IconButton>
          <span className={styles["range"]} aria-live="polite">
            {range}
          </span>
          <IconButton label={nextLabel} onClick={() => onPage(1)}>
            <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 5l5 5-5 5" />
            </svg>
          </IconButton>
        </div>
      </div>
      <div className={styles["days"]} role="radiogroup" aria-labelledby={legend}>
        {days.map((d) => (
          <label key={d.value} className={cx(styles["day"], d.disabled === true && styles["off"])}>
            <input className={styles["radio"]} type="radio" name={name} value={d.value} aria-label={d.label} checked={value === d.value} disabled={d.disabled === true} onChange={() => onChange(d.value)} />
            <span className={styles["weekday"]} aria-hidden="true">
              {d.weekday}
            </span>
            <span className={styles["number"]} aria-hidden="true">
              {d.day}
            </span>
            <span className={styles["note"]} aria-hidden="true">
              {d.note ?? ""}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
