import { addDays, addMonths, isIsoDate, mondayOf, type IsoDate } from "@sinew/domain";
import { useEffect, useId, useState } from "react";
import { cx } from "../cx";
import { Button, IconButton } from "./Button";
import styles from "./DayStrip.module.css";

export interface DayStripFormat {
  /** The whole name, read aloud («lun 2 nov»). */
  readonly dayLabel: (day: IsoDate) => string;
  /** The short weekday shown above the number. */
  readonly weekday: (day: IsoDate) => string;
  /** The day number. */
  readonly dayNumber: (day: IsoDate) => string;
  /** The range the strip shows («2 nov – 8 nov»). */
  readonly range: (from: IsoDate, to: IsoDate) => string;
  /** Names of the two arrows («Previous week», «Next week»). */
  readonly previous: string;
  readonly next: string;
  /** The word under the number of the day the item is on now («here»). */
  readonly here: string;
}

/**
 * The four longer jumps, a month or a year at a time, for a day far from today. The full names are read aloud («Mese prima»); the short words are
 * what is drawn beside the arrow («Mese») and must be part of the full name.
 */
export interface DayStripJump {
  readonly previousYear: string;
  readonly previousMonth: string;
  readonly nextMonth: string;
  readonly nextYear: string;
  readonly previousYearShort: string;
  readonly previousMonthShort: string;
  readonly nextMonthShort: string;
  readonly nextYearShort: string;
}

function Chevron({ back = false }: { readonly back?: boolean }) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={back ? "M12 5l-5 5 5 5" : "M8 5l5 5-5 5"} />
    </svg>
  );
}

export interface DayStripProps {
  /** Names the choice («To which day»). */
  readonly label: string;
  /** The week the strip opens on (the week of the day the sheet is about). */
  readonly anchor: IsoDate;
  readonly value: IsoDate | null;
  readonly onChange: (day: IsoDate) => void;
  readonly format: DayStripFormat;
  /** The day the item is on now: shown with the «here» word, but it cannot be chosen as the destination. */
  readonly origin?: IsoDate;
  /** The last day that can be chosen (today, for a photo): the later ones are shown and cannot be chosen. */
  readonly max?: IsoDate;
  /** The first day that can be chosen (today, for a deadline): the earlier ones are shown and cannot be chosen. */
  readonly min?: IsoDate;
  /** Adds a second row of jumps by month and by year (for periods that reach back months). Without it the strip pages by week only. */
  readonly jump?: DayStripJump;
}

/**
 * Choose one day among the seven of a week, a week at a time with the arrows: any day is reachable with no calendar widget
 * and no native date field. Native radios underneath (arrows move the choice, «n of m» is read aloud); the chosen day is
 * drawn with tone AND weight, so it never rests on hue alone. The one day picker of the app (moving a workout, copying a
 * day, adding a photo): the same look in every browser.
 */
export function DayStrip({ label, anchor, value, onChange, format, origin, max, min, jump }: DayStripProps) {
  const name = useId();
  const legend = useId();
  const [monday, setMonday] = useState(() => mondayOf(anchor));
  // A choice made from outside (the form opens on another day, a draft is discarded) brings its week into view; paging away by hand does not.
  useEffect(() => {
    if (value !== null) setMonday((current) => (value >= current && value <= addDays(current, 6) ? current : mondayOf(value)));
  }, [value]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const range = format.range(monday, addDays(monday, 6));
  const onPage = (step: -1 | 1): void => setMonday((current) => addDays(current, step * 7));
  // Months move the middle of the week (Thursday), so a jump never lands on a week that is mostly the neighbouring month; the strip stays on whole weeks.
  const onJump = (months: number): void => setMonday((current) => mondayOf(addMonths(addDays(current, 3), months)));
  return (
    <div className={styles["strip"]}>
      <div className={styles["bar"]}>
        <span id={legend} className={styles["legend"]}>
          {label}
        </span>
        <div className={styles["pager"]}>
          <IconButton label={format.previous} onClick={() => onPage(-1)}>
            <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 5l-5 5 5 5" />
            </svg>
          </IconButton>
          <span className={styles["range"]} aria-live="polite">
            {range}
          </span>
          <IconButton label={format.next} onClick={() => onPage(1)}>
            <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 5l5 5-5 5" />
            </svg>
          </IconButton>
        </div>
      </div>
      {jump !== undefined && (
        <div className={styles["jumps"]}>
          <Button variant="tonal" className={styles["jump"]} aria-label={jump.previousYear} onClick={() => onJump(-12)}>
            <Chevron back />
            {jump.previousYearShort}
          </Button>
          <Button variant="tonal" className={styles["jump"]} aria-label={jump.previousMonth} onClick={() => onJump(-1)}>
            <Chevron back />
            {jump.previousMonthShort}
          </Button>
          <Button variant="tonal" className={styles["jump"]} aria-label={jump.nextMonth} onClick={() => onJump(1)}>
            {jump.nextMonthShort}
            <Chevron />
          </Button>
          <Button variant="tonal" className={styles["jump"]} aria-label={jump.nextYear} onClick={() => onJump(12)}>
            {jump.nextYearShort}
            <Chevron />
          </Button>
        </div>
      )}
      <div className={styles["days"]} role="radiogroup" aria-labelledby={legend}>
        {days.map((day) => {
          const here = origin === day;
          const disabled = here || (max !== undefined && day > max) || (min !== undefined && day < min);
          return (
            <label key={day} className={cx(styles["day"], disabled && styles["off"])}>
              <input
                className={styles["radio"]}
                type="radio"
                name={name}
                value={day}
                aria-label={format.dayLabel(day)}
                checked={value === day}
                disabled={disabled}
                onChange={(event) => {
                  if (isIsoDate(event.target.value)) onChange(event.target.value);
                }}
              />
              <span className={styles["weekday"]} aria-hidden="true">
                {format.weekday(day)}
              </span>
              <span className={styles["number"]} aria-hidden="true">
                {format.dayNumber(day)}
              </span>
              <span className={styles["note"]} aria-hidden="true">
                {here ? format.here : ""}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
