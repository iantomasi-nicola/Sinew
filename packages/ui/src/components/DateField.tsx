import { isIsoDate, type IsoDate } from "@sinew/domain";
import { flushSync } from "react-dom";
import { lazy, Suspense, useId, useRef, useState } from "react";
import { Field, type FieldProps } from "./Field";
import { IconButton } from "./Button";
import type { DatePickerMessages } from "./DatePicker";
import styles from "./DateField.module.css";

export type DateOrder = "dmy" | "mdy";

/** Everything the field says or writes, in the language of the app: the component itself never reads the browser's language. */
export interface DateFieldFormat {
  /** The order a person types a date in: day first (it) or month first (en). */
  readonly order: DateOrder;
  /** What the empty field shows («gg/mm/aaaa», «mm/dd/yyyy»). */
  readonly placeholder: string;
  /** The day as typed, in that order («05/11/2026»). */
  readonly typed: (day: IsoDate) => string;
  /** The day in words, shown when the field is not being edited («gio 5 nov 2026»). */
  readonly long: (day: IsoDate) => string;
  /** The day as read aloud on its button («giovedì 5 novembre 2026»). */
  readonly dayLabel: (day: IsoDate) => string;
  /** «novembre 2026». */
  readonly monthTitle: (day: IsoDate) => string;
  /** Seven short weekday names, Monday first. */
  readonly weekdays: readonly string[];
  readonly messages: DatePickerMessages & {
    readonly open: string;
    readonly invalid: string;
    readonly tooEarly: string;
    readonly tooLate: string;
  };
}

/**
 * Reads a date the way people write it: three numbers split by «/», «.», «-» or a space, in the order of the language
 * (the year may have two digits: 20xx). A real calendar day, or `null`. The ISO form «2026-11-05» is always understood.
 */
export function parseDateText(text: string, order: DateOrder): IsoDate | null {
  const trimmed = text.trim();
  if (isIsoDate(trimmed)) return trimmed;
  const match = /^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{4}|\d{2})$/.exec(trimmed);
  if (match === null) return null;
  const [first, second] = [Number(match[1]), Number(match[2])];
  const year = match[3] as string;
  const [day, month] = order === "dmy" ? [first, second] : [second, first];
  const candidate = `${year.length === 2 ? `20${year}` : year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isIsoDate(candidate) ? candidate : null;
}

export interface DateFieldProps extends Omit<FieldProps, "type" | "value" | "onChange" | "inputMode" | "action" | "min" | "max" | "placeholder"> {
  /** `YYYY-MM-DD`, or `""` when there is no date. */
  readonly value: string;
  /** Called with `YYYY-MM-DD` as soon as the text is a whole, allowed date, and with `""` when it is empty or not one. */
  readonly onChange: (value: string) => void;
  readonly format: DateFieldFormat;
  /** Today in the person's time zone (the UI package never reads the clock): for «Today» and «Yesterday» and where the picker opens. */
  readonly today: IsoDate;
  /** The first and the last day that can be chosen. */
  readonly min?: IsoDate;
  readonly max?: IsoDate;
}

const DatePicker = lazy(() => import("./DatePicker"));

function CalendarIcon() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="3" y="4.5" width="14" height="12.5" rx="2" />
      <path d="M3 8.5h14M7 3v3M13 3v3" />
    </svg>
  );
}

/**
 * A calendar day, the same in every browser and in the language of the app (the native date input follows the language of the browser:
 * «mm/dd/yyyy» in an Italian app). Written in words when at rest («gio 5 nov 2026»), typed as numbers in the order of the language
 * (the text switches to that form on focus), or chosen from a picker that opens under the field and is loaded only when asked for.
 * Outside the value is always `YYYY-MM-DD`. Errors are said in words once the field is left.
 */
export function DateField({ value, onChange, format, today, min, max, label, error, ...rest }: DateFieldProps) {
  const panel = useId();
  const input = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(value);
  // The owner changed the value (a reset, another item) and the text on screen is not what it came from: the text follows the value.
  if (value !== seen) {
    setSeen(value);
    if (editing !== null && (parseDateText(editing, format.order) ?? "") !== value) setEditing(null);
  }
  const day = isIsoDate(value) ? value : null;
  const text = editing ?? (day === null ? "" : format.long(day));

  const problem = (candidate: string): string | null => {
    if (candidate.trim() === "") return null;
    const parsed = parseDateText(candidate, format.order);
    if (parsed === null) return format.messages.invalid;
    if (min !== undefined && parsed < min) return format.messages.tooEarly;
    if (max !== undefined && parsed > max) return format.messages.tooLate;
    return null;
  };
  const wrong = error ?? (touched ? problem(text) : null);

  const pick = (next: IsoDate): void => {
    setEditing(null);
    setTouched(false);
    setOpen(false);
    onChange(next);
    input.current?.focus();
  };

  return (
    <div className={styles["date"]}>
      <Field
        {...rest}
        actionBeside
        label={label}
        ref={input}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={format.placeholder}
        value={text}
        {...(wrong !== null ? { error: wrong } : {})}
        action={
          <IconButton label={format.messages.open} variant="tonal" aria-expanded={open} aria-controls={panel} disabled={rest.disabled === true} onClick={() => setOpen((o) => !o)}>
            <CalendarIcon />
          </IconButton>
        }
        onFocus={(event) => {
          if (day === null) return;
          const element = event.currentTarget;
          // The numeric text is on screen before the focus settles, and selected, so what is typed or pasted replaces it.
          flushSync(() => setEditing(format.typed(day)));
          element.select();
        }}
        onChange={(event) => {
          const next = event.target.value;
          setEditing(next);
          const parsed = parseDateText(next, format.order);
          onChange(parsed !== null && problem(next) === null ? parsed : "");
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && event.altKey) {
            event.preventDefault();
            setOpen(true);
          }
          if (event.key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }
        }}
        onBlur={() => {
          setTouched(true);
          const parsed = parseDateText(editing ?? "", format.order);
          setEditing(parsed !== null && problem(editing ?? "") === null ? null : editing === "" ? null : editing);
        }}
      />
      {open && (
        <Suspense fallback={null}>
          <DatePicker
            id={panel}
            value={day}
            today={today}
            {...(min !== undefined ? { min } : {})}
            {...(max !== undefined ? { max } : {})}
            format={format}
            onPick={pick}
            onClose={() => {
              setOpen(false);
              input.current?.focus();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
