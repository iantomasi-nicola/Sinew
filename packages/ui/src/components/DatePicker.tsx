import { addDays, addMonths, weekdayIndex, type IsoDate } from "@sinew/domain";
import { useEffect, useRef, useState } from "react";
import { cx } from "../cx";
import { Button, IconButton } from "./Button";
import type { DateFieldFormat } from "./DateField";
import styles from "./DatePicker.module.css";

export interface DatePickerMessages {
  readonly picker: string;
  readonly today: string;
  readonly yesterday: string;
  readonly previousDay: string;
  readonly nextDay: string;
  readonly previousMonth: string;
  readonly nextMonth: string;
  readonly previousYear: string;
  readonly nextYear: string;
}

interface DatePickerProps {
  readonly id: string;
  readonly value: IsoDate | null;
  readonly today: IsoDate;
  readonly min?: IsoDate;
  readonly max?: IsoDate;
  readonly format: DateFieldFormat;
  readonly onPick: (day: IsoDate) => void;
  readonly onClose: () => void;
}

function Arrow({ path }: { readonly path: string }) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={path} />
    </svg>
  );
}
const BACK = "M12 5l-5 5 5 5";
const FORWARD = "M8 5l5 5-5 5";
const BACK_2 = "M10 5l-5 5 5 5M16 5l-5 5 5 5";
const FORWARD_2 = "M4 5l5 5-5 5M10 5l5 5-5 5";

/** The calendar of one month under a date field: loaded only when someone asks for it. */
export default function DatePicker({ id, value, today, min, max, format, onPick, onClose }: DatePickerProps) {
  const messages = format.messages;
  const clamp = (day: IsoDate): IsoDate => (min !== undefined && day < min ? min : max !== undefined && day > max ? max : day);
  const allowed = (day: IsoDate): boolean => (min === undefined || day >= min) && (max === undefined || day <= max);
  const [cursor, setCursor] = useState<IsoDate>(() => clamp(value ?? today));
  const moved = useRef(true);
  const root = useRef<HTMLDivElement>(null);

  // The focus lands on the chosen day when the picker opens and follows the keyboard; the mouse and the touch leave it where it is.
  useEffect(() => {
    if (!moved.current) return;
    root.current?.querySelector<HTMLButtonElement>(`button[data-day="${cursor}"]`)?.focus();
  }, [cursor]);

  // Opened at the bottom of a form, the picker comes fully into view, shortcuts included.
  useEffect(() => {
    root.current?.scrollIntoView?.({ block: "nearest" });
  }, []);

  const go = (next: IsoDate, withFocus: boolean): void => {
    moved.current = withFocus;
    setCursor(clamp(next));
  };

  const first = `${cursor.slice(0, 7)}-01` as IsoDate;
  const lastDay = addDays(addMonths(first, 1), -1);
  const lead = weekdayIndex(first);
  const days = Array.from({ length: Number(lastDay.slice(8)) }, (_, i) => addDays(first, i));
  const monthAllowed = (months: number): boolean => {
    const target = addMonths(first, months);
    return months < 0 ? min === undefined || addDays(addMonths(target, 1), -1) >= min : max === undefined || target <= max;
  };
  const yesterday = addDays(today, -1);
  const base = value ?? today;

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const step: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const delta = step[event.key];
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (delta !== undefined && (event.target as HTMLElement).dataset["day"] !== undefined) {
      event.preventDefault();
      go(addDays(cursor, delta), true);
    } else if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      go(addMonths(cursor, (event.key === "PageUp" ? -1 : 1) * (event.shiftKey ? 12 : 1)), true);
    }
  };

  return (
    <div ref={root} id={id} role="group" aria-label={messages.picker} className={styles["picker"]} onKeyDown={onKeyDown}>
      <div className={styles["bar"]}>
        <IconButton label={messages.previousYear} disabled={!monthAllowed(-12)} onClick={() => go(addMonths(cursor, -12), false)}>
          <Arrow path={BACK_2} />
        </IconButton>
        <IconButton label={messages.previousMonth} disabled={!monthAllowed(-1)} onClick={() => go(addMonths(cursor, -1), false)}>
          <Arrow path={BACK} />
        </IconButton>
        <span className={styles["title"]} aria-live="polite">
          {format.monthTitle(first)}
        </span>
        <IconButton label={messages.nextMonth} disabled={!monthAllowed(1)} onClick={() => go(addMonths(cursor, 1), false)}>
          <Arrow path={FORWARD} />
        </IconButton>
        <IconButton label={messages.nextYear} disabled={!monthAllowed(12)} onClick={() => go(addMonths(cursor, 12), false)}>
          <Arrow path={FORWARD_2} />
        </IconButton>
      </div>
      <div className={styles["grid"]}>
        {format.weekdays.map((name) => (
          <span key={name} className={styles["weekday"]} aria-hidden="true">
            {name}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead-${String(i)}`} aria-hidden="true" />
        ))}
        {days.map((day) => (
          <button
            key={day}
            type="button"
            data-day={day}
            className={cx(styles["day"], day === value && styles["chosen"], day === today && styles["today"])}
            aria-label={format.dayLabel(day)}
            aria-pressed={day === value}
            aria-current={day === today ? "date" : undefined}
            tabIndex={day === cursor ? 0 : -1}
            disabled={!allowed(day)}
            onClick={() => onPick(day)}
          >
            {String(Number(day.slice(8)))}
          </button>
        ))}
      </div>
      <div className={styles["shortcuts"]}>
        <Button variant="tonal" disabled={!allowed(today)} onClick={() => onPick(today)}>
          {messages.today}
        </Button>
        <Button variant="tonal" disabled={!allowed(yesterday)} onClick={() => onPick(yesterday)}>
          {messages.yesterday}
        </Button>
        <IconButton label={messages.previousDay} variant="tonal" disabled={!allowed(addDays(base, -1))} onClick={() => onPick(addDays(base, -1))}>
          <Arrow path={BACK} />
        </IconButton>
        <IconButton label={messages.nextDay} variant="tonal" disabled={!allowed(addDays(base, 1))} onClick={() => onPick(addDays(base, 1))}>
          <Arrow path={FORWARD} />
        </IconButton>
      </div>
    </div>
  );
}
