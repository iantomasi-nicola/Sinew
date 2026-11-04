import { Button, Field } from "@sinew/ui";
import { nudge, parseKg, parseReps, type Parsed } from "./model";
import type { WorkoutText } from "./useWords";
import styles from "./Live.module.css";

export interface SetValues {
  readonly reps: string;
  readonly kg: string;
}

/** What the fields hold, as numbers for the machine: absent for an empty field (not measured, never zero); `null` when a field is not valid. */
export function readSetValues(values: SetValues): { readonly reps?: number; readonly loadKg?: number } | null {
  const reps = parseReps(values.reps);
  const kg = parseKg(values.kg);
  if (reps.kind === "invalid" || kg.kind === "invalid") return null;
  return { ...(reps.kind === "value" ? { reps: reps.value } : {}), ...(kg.kind === "value" ? { loadKg: kg.value } : {}) };
}

interface StepperProps {
  readonly label: string;
  readonly value: string;
  readonly parsed: Parsed;
  readonly inputMode: "numeric" | "decimal";
  readonly less: string;
  readonly more: string;
  readonly invalid: string;
  readonly onChange: (next: string) => void;
  readonly onStep: (delta: 1 | -1) => void;
}

/** A big number to correct with one thumb: the field in the middle, a button on each side. */
function Stepper({ label, value, parsed, inputMode, less, more, invalid, onChange, onStep }: StepperProps) {
  return (
    <div className={styles["stepper"]}>
      <Button variant="tonal" aria-label={less} onClick={() => onStep(-1)}>
        −
      </Button>
      <Field label={label} value={value} inputMode={inputMode} autoComplete="off" onChange={(event) => onChange(event.target.value)} {...(parsed.kind === "invalid" ? { error: invalid } : {})} />
      <Button variant="tonal" aria-label={more} onClick={() => onStep(1)}>
        +
      </Button>
    </div>
  );
}

export interface SetEditorProps {
  readonly values: SetValues;
  readonly onChange: (next: SetValues) => void;
  /** The load of the plan is body weight: nothing to prefill. */
  readonly bodyweight: boolean;
  readonly text: WorkoutText;
}

/** The two numbers of a set, prefilled with the plan (or with what the previous set of the exercise really was): one tap on Done when nothing changed. */
export function SetEditor({ values, onChange, bodyweight, text }: SetEditorProps) {
  const { t, decimalComma } = text;
  return (
    <div className={styles["editor"]}>
      <Stepper
        label={t("set.reps")}
        value={values.reps}
        parsed={parseReps(values.reps)}
        inputMode="numeric"
        less={t("set.repsLess")}
        more={t("set.repsMore")}
        invalid={t("set.invalid")}
        onChange={(reps) => onChange({ ...values, reps })}
        onStep={(delta) => onChange({ ...values, reps: nudge(values.reps, delta, true, decimalComma) })}
      />
      <Stepper
        label={t("set.kg")}
        value={values.kg}
        parsed={parseKg(values.kg)}
        inputMode="decimal"
        less={t("set.kgLess")}
        more={t("set.kgMore")}
        invalid={t("set.invalid")}
        onChange={(kg) => onChange({ ...values, kg })}
        onStep={(delta) => onChange({ ...values, kg: nudge(values.kg, delta * 2.5, false, decimalComma) })}
      />
      {bodyweight && <p className={styles["hint"]}>{t("set.bodyweightHint")}</p>}
    </div>
  );
}
