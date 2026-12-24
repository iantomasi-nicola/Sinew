import { ErrorState, Skeleton, VisuallyHidden } from "@sinew/ui";
import type { StoredRecord } from "@sinew/data";
import { useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import type { CollectionState } from "../../../data/useCollection";
import { useCatalog } from "../../../i18n/catalog";
import styles from "../Foods.module.css";
import { FOODS_MESSAGES } from "../messages";

export interface SelectOption {
  readonly value: string;
  readonly label: string;
}

/** A labelled native selector: the platform picker is the best control on a phone. */
export function SelectField({ label, value, options, onChange, hint }: { readonly label: string; readonly value: string; readonly options: readonly SelectOption[]; readonly onChange: (value: string) => void; readonly hint?: string }) {
  const id = useId();
  return (
    <div className={styles["fieldBox"]}>
      <label className={styles["fieldLabel"]} htmlFor={id}>
        {label}
      </label>
      <select id={id} className={styles["select"]} value={value} aria-describedby={hint === undefined ? undefined : `${id}-hint`} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {hint !== undefined && (
        <p id={`${id}-hint`} className={styles["fieldHint"]}>
          {hint}
        </p>
      )}
    </div>
  );
}

/** A number with its unit written inside the field, at the end: short label above, «?» while the value is unknown. */
export function ValueField({
  label,
  unit,
  error,
  hint,
  ...rest
}: { readonly label: string; readonly unit: string; readonly error?: string; readonly hint?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "aria-invalid" | "aria-describedby" | "className">) {
  const id = useId();
  const describedBy = [hint === undefined ? null : `${id}-hint`, error === undefined ? null : `${id}-error`].filter((x) => x !== null).join(" ");
  return (
    <div className={styles["fieldBox"]}>
      <label className={styles["fieldLabel"]} htmlFor={id}>
        {label}
        <VisuallyHidden> ({unit})</VisuallyHidden>
      </label>
      <div className={styles["valueControl"]}>
        <input
          {...rest}
          id={id}
          className={`${styles["valueInput"]} ${error === undefined ? "" : styles["invalid"]}`}
          placeholder="?"
          aria-invalid={error === undefined ? undefined : true}
          aria-describedby={describedBy === "" ? undefined : describedBy}
        />
        <span className={styles["valueUnit"]} aria-hidden="true">
          {unit}
        </span>
      </div>
      {hint !== undefined && (
        <p id={`${id}-hint`} className={`${styles["fieldHint"]} ${styles["missing"]}`}>
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p id={`${id}-error`} className={styles["fieldError"]} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function TextAreaField({ label, error, className = "", ...rest }: { readonly label: string; readonly error?: string } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id" | "aria-invalid">) {
  const id = useId();
  return (
    <div className={`${styles["fieldBox"]} ${className}`}>
      <label className={styles["fieldLabel"]} htmlFor={id}>
        {label}
      </label>
      <textarea {...rest} id={id} className={styles["textarea"]} aria-invalid={error === undefined ? undefined : true} aria-describedby={error === undefined ? undefined : `${id}-error`} />
      {error !== undefined && (
        <p id={`${id}-error`} className={styles["fieldError"]} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Loading and failure of a collection, in words; the content only when the records are there. */
export function CollectionGate({ state, children }: { readonly state: CollectionState; readonly children: (records: readonly StoredRecord[]) => ReactNode }) {
  const t = useCatalog(FOODS_MESSAGES);
  if (state.status === "loading") {
    return (
      <div className={styles["stack"]} role="status">
        <Skeleton height="3.5rem" />
        <Skeleton height="3.5rem" />
        <Skeleton height="3.5rem" />
        <VisuallyHidden>{t("loading")}</VisuallyHidden>
      </div>
    );
  }
  if (state.status === "failed") return <ErrorState title={t("loadFailed")}>{t("loadFailedBody")}</ErrorState>;
  return <>{children(state.records)}</>;
}
