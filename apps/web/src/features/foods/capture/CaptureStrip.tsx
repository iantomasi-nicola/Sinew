import { normalizeBarcode } from "@sinew/domain";
import { Button, Field } from "@sinew/ui";
import { useId, useState } from "react";
import { useNavigate } from "react-router";
import { useCatalog } from "../../../i18n/catalog";
import { Icon, type IconName } from "../../../icons/Icon";
import { FOODS_MESSAGES } from "../messages";
import styles from "./CaptureStrip.module.css";
import { CAPTURE_MESSAGES } from "./messages";

/** The longest description handed to the AI sheet (the sheet shows it before anything leaves the device). */
export const DESCRIBE_MAX = 300;

export interface CaptureStripProps {
  /** A new food offers every way in; an existing one only the ways to update it. */
  readonly mode: "new" | "edit";
  /** Opens the one photo screen (camera, gallery, bar code, label). */
  readonly onPhoto: () => void;
  /** Opens the AI sheet over the editor. */
  readonly onAiFill: () => void;
  /** A line about the food: it becomes the name (if empty) and the description, and the AI sheet opens. */
  readonly onDescribe: (text: string) => void;
}

/**
 * Every way to start a food, in one compact strip at the top of the editor: Photo (the main one: camera or gallery, bar code
 * first and the AI for the label), a typed code, a line described to the AI, and the AI fill of what is already written.
 */
export function CaptureStrip({ mode, onPhoto, onAiFill, onDescribe }: CaptureStripProps) {
  const t = useCatalog(CAPTURE_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  const panelId = useId();
  const [open, setOpen] = useState<"type" | "describe" | null>(null);

  const glyph = (name: IconName) => (
    <span className={styles["glyph"]} aria-hidden="true">
      <Icon name={name} />
    </span>
  );
  const toggle = (which: "type" | "describe") => (
    <Button variant="tonal" aria-expanded={open === which} aria-controls={panelId} onClick={() => setOpen(open === which ? null : which)}>
      {glyph(which === "type" ? "keyboard" : "sparkle")}
      {t(which === "type" ? "strip.type" : "strip.describe")}
    </Button>
  );

  return (
    <section className={styles["root"]} aria-label={t(mode === "new" ? "strip.titleNew" : "strip.titleEdit")}>
      <div className={styles["row"]} data-mode={mode}>
        <Button onClick={onPhoto}>
          {glyph("camera")}
          {t("strip.photo")}
        </Button>
        {mode === "new" && toggle("type")}
        {mode === "new" && toggle("describe")}
        <Button variant="tonal" onClick={onAiFill}>
          {glyph("sparkle")}
          {tf("form.aiFill")}
        </Button>
      </div>
      <div id={panelId} className={styles["panel"]}>
        {open === "type" && <TypeCode />}
        {open === "describe" && <Describe onDescribe={onDescribe} />}
      </div>
    </section>
  );
}

/** A code typed by hand: same checks as everywhere (digits, length, check digit, leading zeros kept), then Open Food Facts. */
function TypeCode() {
  const t = useCatalog(CAPTURE_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const normal = normalizeBarcode(text);
        if (!normal.ok) {
          setProblem(tf(`off.bad.${normal.error}`));
          return;
        }
        void navigate(`/foods/off/${normal.value}`);
      }}
    >
      <Field
        label={t("strip.typeField")}
        name="strip-barcode"
        inputMode="numeric"
        autoComplete="off"
        autoFocus
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setProblem(null);
        }}
        hint={t("strip.typeHint")}
        action={<Button type="submit">{t("strip.typeGo")}</Button>}
        {...(problem === null ? {} : { error: problem })}
      />
    </form>
  );
}

function Describe({ onDescribe }: { readonly onDescribe: (text: string) => void }) {
  const t = useCatalog(CAPTURE_MESSAGES);
  const [text, setText] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const clean = text.trim().replace(/\s+/g, " ").slice(0, DESCRIBE_MAX);
        if (clean !== "") onDescribe(clean);
      }}
    >
      <Field
        label={t("strip.describeField")}
        name="strip-describe"
        autoComplete="off"
        autoFocus
        enterKeyHint="go"
        maxLength={DESCRIBE_MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
        hint={t("strip.describeHint")}
        action={
          <Button type="submit" disabled={text.trim() === ""}>
            {t("strip.describeGo")}
          </Button>
        }
      />
    </form>
  );
}
