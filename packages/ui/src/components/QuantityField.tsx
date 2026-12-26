import { convertQuantity, createQuantity, isUnit, type Conversion, type Quantity, type Unit } from "@sinew/domain";
import { useId, useState, type ChangeEvent } from "react";
import { cx } from "../cx";
import { Select } from "./Select";
import styles from "./QuantityField.module.css";

/** `empty` is a real answer ("no value"), never zero; `invalid` means the text cannot be a quantity. */
export type QuantityStatus = "empty" | "valid" | "invalid";

export interface QuantityFieldMessages {
  /** The amount is below zero. */
  readonly negative: string;
  /** The text is not a plain decimal number. */
  readonly notANumber: string;
  /** The chosen unit cannot be converted into the alternative unit (a conversion is missing). */
  readonly incompatible: string;
}

export interface QuantityAlternative {
  readonly unit: Unit;
  /** Needed only to cross dimensions (for example grams to millilitres). */
  readonly conversion?: Conversion;
  /** Writes the converted quantity for the reader, for example "≈ 1,5 kg". */
  readonly format: (converted: Quantity) => string;
}

export interface QuantityFieldProps {
  readonly label: string;
  /** Accessible name of the unit selector. */
  readonly unitLabel: string;
  /** Units offered, the first one is used when there is no initial value. */
  readonly units: readonly [Unit, ...Unit[]];
  /** The localised name of a unit. */
  readonly unitName: (unit: Unit) => string;
  readonly messages: QuantityFieldMessages;
  readonly defaultValue?: Quantity | null;
  /** Separator written when the initial value is shown. Typing accepts both. */
  readonly decimalSeparator?: "." | ",";
  readonly hint?: string;
  readonly alternative?: QuantityAlternative;
  readonly disabled?: boolean;
  readonly name?: string;
  /** Emits `null` for an empty or invalid field, with the status that tells them apart. */
  readonly onChange: (value: Quantity | null, status: QuantityStatus) => void;
}

type AmountError = "negative" | "notANumber";
type Parsed = { readonly kind: "empty" } | { readonly kind: "amount"; readonly amount: number } | { readonly kind: "error"; readonly error: AmountError };

const PLAIN_DECIMAL = /^(\d+[.,]?\d*|[.,]\d+)$/;

/** Accepts a comma or a point as decimal separator; anything else (thousands separators, exponents, signs) is rejected. */
function parseAmount(text: string): Parsed {
  const trimmed = text.trim();
  if (trimmed === "") return { kind: "empty" };
  const negative = trimmed.startsWith("-");
  const body = negative ? trimmed.slice(1).trim() : trimmed;
  if (!PLAIN_DECIMAL.test(body)) return { kind: "error", error: "notANumber" };
  if (negative) return { kind: "error", error: "negative" };
  return { kind: "amount", amount: Number(body.replace(",", ".")) };
}

interface Evaluation {
  readonly value: Quantity | null;
  readonly status: QuantityStatus;
  readonly error: keyof QuantityFieldMessages | null;
  readonly converted: Quantity | null;
}

function evaluate(text: string, unit: Unit, alternative: QuantityAlternative | undefined): Evaluation {
  const invalid = (error: keyof QuantityFieldMessages): Evaluation => ({ value: null, status: "invalid", error, converted: null });
  const parsed = parseAmount(text);
  if (parsed.kind === "empty") return { value: null, status: "empty", error: null, converted: null };
  if (parsed.kind === "error") return invalid(parsed.error);
  const created = createQuantity(parsed.amount, unit);
  if (!created.ok) return invalid("notANumber");
  // Showing a quantity as itself would only repeat the number.
  if (alternative === undefined || alternative.unit === unit) return { value: created.value, status: "valid", error: null, converted: null };
  const converted = convertQuantity(created.value, alternative.unit, alternative.conversion);
  if (!converted.ok) return invalid("incompatible");
  return { value: created.value, status: "valid", error: null, converted: converted.value };
}

/** A decimal field with a unit selector. Empty is `null`, never 0; every error is tied to the input and announced. */
export function QuantityField({
  label, unitLabel, units, unitName, messages, defaultValue = null, decimalSeparator = ".", hint, alternative, disabled, name, onChange,
}: QuantityFieldProps) {
  const id = useId();
  const [text, setText] = useState(defaultValue === null ? "" : String(defaultValue.amount).replace(".", decimalSeparator));
  const [unit, setUnit] = useState<Unit>(defaultValue?.unit ?? units[0]);
  // A stored value may use a unit the field does not offer: keep it selectable rather than reinterpret the amount.
  const options = units.includes(unit) ? units : [...units, unit];
  const current = evaluate(text, unit, alternative);

  const commit = (nextText: string, nextUnit: Unit) => {
    const next = evaluate(nextText, nextUnit, alternative);
    onChange(next.value, next.status);
  };
  const onText = (event: ChangeEvent<HTMLInputElement>) => {
    setText(event.target.value);
    commit(event.target.value, unit);
  };
  const onUnit = (event: ChangeEvent<HTMLSelectElement>) => {
    const next = event.target.value;
    if (!isUnit(next)) return;
    setUnit(next);
    commit(text, next);
  };

  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const altId = `${id}-alt`;
  const error = current.error === null ? null : messages[current.error];
  const describedBy = [hint !== undefined ? hintId : null, error !== null ? errorId : null, current.converted !== null ? altId : null].filter((x) => x !== null).join(" ");

  return (
    <div className={styles["field"]}>
      <label className={styles["label"]} htmlFor={`${id}-input`}>
        {label}
      </label>
      <div className={styles["control"]}>
        <input
          id={`${id}-input`}
          className={cx(styles["input"], error !== null && styles["invalid"])}
          type="text"
          inputMode="decimal"
          enterKeyHint="done"
          autoComplete="off"
          name={name}
          value={text}
          disabled={disabled}
          aria-invalid={error !== null || undefined}
          aria-describedby={describedBy === "" ? undefined : describedBy}
          onChange={onText}
        />
        <Select fit className={styles["unit"]} aria-label={unitLabel} value={unit} disabled={disabled} onChange={onUnit}>
          {options.map((u) => (
            <option key={u} value={u}>
              {unitName(u)}
            </option>
          ))}
        </Select>
      </div>
      {hint !== undefined && (
        <p id={hintId} className={styles["hint"]}>
          {hint}
        </p>
      )}
      {error !== null && (
        <p id={errorId} className={styles["error"]} role="alert">
          {error}
        </p>
      )}
      {current.converted !== null && alternative !== undefined && (
        <p id={altId} className={styles["hint"]}>
          {alternative.format(current.converted)}
        </p>
      )}
    </div>
  );
}
