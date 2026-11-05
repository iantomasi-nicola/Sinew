import { useState } from "react";
import { Field, type FieldProps } from "./Field";

/**
 * Reads a time the way people write it and gives back «HH:MM» (24 hours), or `null` when it is not a time:
 * «9» → 09:00, «930» → 09:30, «9.30» → 09:30, «18:05» → 18:05. Hours 00–23, minutes 00–59.
 */
export function parseTime(text: string): string | null {
  const match = /^(\d{1,2})[:.h]?(\d{2})?$/.exec(text.trim());
  if (match === null) return null;
  const hours = Number(match[1]);
  const minutes = match[2] === undefined ? 0 : Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export interface TimeFieldProps extends Omit<FieldProps, "type" | "value" | "onChange" | "error" | "inputMode"> {
  /** «HH:MM», or `""` when there is no time. */
  readonly value: string;
  /** Called with «HH:MM» as soon as the text is a whole time, and with `""` when it is empty or not a time. */
  readonly onChange: (value: string) => void;
  /** What to say when the text is not a time. */
  readonly invalid: string;
}

/**
 * A time of day in 24 hours, always the same in every browser (the native time input follows the language of the browser:
 * AM/PM, a picker nobody asked for). A numeric keypad on a phone; the text is tidied to «HH:MM» when the field is left.
 */
export function TimeField({ value, onChange, invalid, placeholder = "hh:mm", ...rest }: TimeFieldProps) {
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  // The owner changed the value (a reset, another item): the text follows it.
  if (value !== shown) {
    setShown(value);
    setText(value);
  }
  const wrong = text.trim() !== "" && parseTime(text) === null;

  return (
    <Field
      {...rest}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder={placeholder}
      value={text}
      {...(wrong ? { error: invalid } : {})}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        const time = parseTime(next);
        const emitted = time === null ? "" : time;
        setShown(emitted);
        onChange(emitted);
      }}
      onBlur={() => {
        const time = parseTime(text);
        if (time !== null) setText(time);
      }}
    />
  );
}
