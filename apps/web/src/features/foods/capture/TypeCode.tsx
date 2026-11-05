import { normalizeBarcode } from "@sinew/domain";
import { Field } from "@sinew/ui";
import { useState } from "react";
import { useCatalog } from "../../../i18n/catalog";
import { FOODS_MESSAGES } from "../messages";
import styles from "./Capture.module.css";
import { CAPTURE_MESSAGES } from "./messages";

export interface TypeCodeProps {
  /** The text in the field (the screen owns it, so its main button can tell whether there is a code to search). */
  readonly text: string;
  readonly onText: (text: string) => void;
  /** A well-formed code was entered (digits, length, check digit; leading zeros kept). */
  readonly onCode: (code: string) => void;
  /** Gives the screen the id of the form, so its one main button submits it. */
  readonly formId: string;
}

/** A code typed by hand, inside the photo screen: same checks as everywhere, then Open Food Facts. The screen's main button submits it. */
export function TypeCode({ text, onText, onCode, formId }: TypeCodeProps) {
  const t = useCatalog(CAPTURE_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      id={formId}
      className={styles["typeCode"]}
      onSubmit={(event) => {
        event.preventDefault();
        const normal = normalizeBarcode(text);
        if (!normal.ok) {
          setProblem(tf(`off.bad.${normal.error}`));
          return;
        }
        onCode(normal.value);
      }}
    >
      <Field
        label={t("photo.typeField")}
        name="photo-barcode"
        inputMode="numeric"
        enterKeyHint="search"
        autoComplete="off"
        value={text}
        onChange={(event) => {
          onText(event.target.value);
          setProblem(null);
        }}
        hint={t("photo.typeHint")}
        {...(problem === null ? {} : { error: problem })}
      />
    </form>
  );
}
