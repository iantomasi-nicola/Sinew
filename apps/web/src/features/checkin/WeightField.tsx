import { Field, IconButton } from "@sinew/ui";
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { Icon } from "../../icons/Icon";
import { stepWeightText } from "./form";
import styles from "./WeightField.module.css";

const { weight: weightInput, steps, muted: mutedInput } = styles;

/** A held button waits, then repeats; after a while it goes faster, so 5 kg is not 50 taps. */
const HOLD_DELAY_MS = 380;
const SLOW_MS = 140;
const FAST_MS = 45;
const FAST_AFTER = 8;

export interface WeightFieldProps {
  readonly label: string;
  /** Names of the two buttons («Togli 0,1 kg», «Aggiungi 0,1 kg»). */
  readonly lessLabel: string;
  readonly moreLabel: string;
  /** What is typed, as text. */
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly locale: string;
  /** Where a step starts from while the field is empty (the last weigh-in); without it an empty field does not step. */
  readonly fallbackKg: number | null;
  readonly name?: string;
  readonly hint?: string;
  readonly error?: string;
  /** The text is an old value nobody has confirmed: it is drawn quieter until the person touches it. */
  readonly muted?: boolean;
}

/**
 * The weight as one big field with the two one-tap steps beside it: shared by the Check-in and Today, so the weight is typed the same way
 * everywhere. Tap = 0,1 kg; hold = repeats and speeds up; arrow keys step as well (the buttons stay out of the tab order: the keyboard
 * keeps its short path).
 */
export function WeightField({ label, lessLabel, moreLabel, value, onChange, locale, fallbackKg, name, hint, error, muted = false }: WeightFieldProps) {
  // The newest text, kept in a ref too: a held button steps several times between two renders.
  const current = useRef(value);
  current.current = value;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A press that started with a pointer is stepped on press; the click that follows it must not step again (a keyboard click has no press).
  const pressed = useRef(false);

  const step = useCallback(
    (direction: 1 | -1): void => {
      const next = stepWeightText(current.current, direction, locale, fallbackKg);
      if (next === null) return;
      current.current = next;
      onChange(next);
    },
    [fallbackKg, locale, onChange],
  );
  const stepRef = useRef(step);
  stepRef.current = step;

  const stop = useCallback((): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  const press = (direction: 1 | -1): void => {
    pressed.current = true;
    stepRef.current(direction);
    let repeats = 0;
    const again = (): void => {
      stepRef.current(direction);
      repeats += 1;
      timer.current = setTimeout(again, repeats >= FAST_AFTER ? FAST_MS : SLOW_MS);
    };
    stop();
    timer.current = setTimeout(again, HOLD_DELAY_MS);
  };
  const release = (): void => {
    stop();
    // The click of this press comes right after; a press that ends elsewhere has no click, so the mark is dropped at once after.
    setTimeout(() => {
      pressed.current = false;
    }, 0);
  };
  const click = (direction: 1 | -1): void => {
    if (pressed.current) return;
    step(direction);
  };

  const button = (direction: 1 | -1, text: string): ReactNode => (
    <IconButton
      label={text}
      variant="tonal"
      tabIndex={-1}
      onPointerDown={(event) => {
        if (event.button === 0) press(direction);
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onContextMenu={(event) => event.preventDefault()}
      onClick={() => click(direction)}
    >
      <Icon name={direction === 1 ? "plus" : "minus"} />
    </IconButton>
  );

  return (
    <Field
      label={label}
      {...(name === undefined ? {} : { name })}
      inputMode="decimal"
      autoComplete="off"
      enterKeyHint="done"
      className={muted ? `${weightInput} ${mutedInput}` : weightInput}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        step(event.key === "ArrowUp" ? 1 : -1);
      }}
      action={
        <div className={steps}>
          {button(-1, lessLabel)}
          {button(1, moreLabel)}
        </div>
      }
      {...(error !== undefined ? { error } : hint !== undefined ? { hint } : {})}
    />
  );
}
