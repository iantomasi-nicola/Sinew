import { ErrorState, Skeleton, VisuallyHidden } from "@sinew/ui";
import type { StoredRecord } from "@sinew/data";
import { useId, type ReactNode, type TextareaHTMLAttributes } from "react";
import { NavLink } from "react-router";
import type { CollectionState } from "../../../data/useCollection";
import { useCatalog } from "../../../i18n/catalog";
import styles from "../Foods.module.css";
import { FOODS_MESSAGES } from "../messages";

/** Foods and recipes are two lists of the same kind of thing; this switches between them. */
export function SectionNav() {
  const t = useCatalog(FOODS_MESSAGES);
  return (
    <nav className={styles["tabs"]} aria-label={t("nav.label")}>
      <NavLink to="/foods" className={styles["tab"] ?? ""}>
        {t("nav.foods")}
      </NavLink>
      <NavLink to="/recipes" className={styles["tab"] ?? ""}>
        {t("nav.recipes")}
      </NavLink>
    </nav>
  );
}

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

export function TextAreaField({ label, error, ...rest }: { readonly label: string; readonly error?: string } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id" | "aria-invalid">) {
  const id = useId();
  return (
    <div className={styles["fieldBox"]}>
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
  if (state.status === "failed") return <ErrorState title={t("loadFailed")}>{state.message}</ErrorState>;
  return <>{children(state.records)}</>;
}
