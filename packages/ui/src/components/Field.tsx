import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { cx } from "../cx";
import styles from "./Field.module.css";

export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "aria-invalid" | "aria-describedby"> {
  readonly label: string;
  readonly hint?: string;
  /** When set the field is invalid and the message is announced. */
  readonly error?: string;
  /**
   * A button or link for the field («Scan», «Search»): it sits at the end of the input, on the same line and level with the
   * input itself, never with the label above it. The hint and the error stay below the pair.
   */
  readonly action?: ReactNode;
  /** The label stays the field's name for assistive technology but is not drawn: the field sits under a heading that already says it (a column of a table of limits). */
  readonly hideLabel?: boolean;
  /** The action never drops under the input, even in a narrow column: the input gives up width instead (an icon beside a date). */
  readonly actionBeside?: boolean;
  /** To move the focus onto the input (React 19 hands `ref` to the component as a prop). */
  readonly ref?: Ref<HTMLInputElement>;
}

export function Field({ label, hint, error, action, actionBeside = false, hideLabel = false, className, ...rest }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint !== undefined ? hintId : null, error !== undefined ? errorId : null].filter((x) => x !== null).join(" ");
  const input = (
    <input
      {...rest}
      id={id}
      className={cx(styles["input"], error !== undefined && styles["invalid"], className)}
      aria-invalid={error !== undefined || undefined}
      aria-describedby={describedBy === "" ? undefined : describedBy}
    />
  );
  return (
    <div className={styles["field"]}>
      <label className={cx(styles["label"], hideLabel && styles["hiddenLabel"])} htmlFor={id}>
        {label}
      </label>
      {action === undefined ? (
        input
      ) : (
        <div className={cx(styles["control"], actionBeside && styles["beside"])}>
          {input}
          <div className={styles["action"]}>{action}</div>
        </div>
      )}
      {hint !== undefined && (
        <p id={hintId} className={styles["hint"]}>
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p id={errorId} className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
