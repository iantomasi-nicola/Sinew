import { Button } from "@sinew/ui";
import { useCatalog } from "../../../i18n/catalog";
import { Icon, type IconName } from "../../../icons/Icon";
import { FOODS_MESSAGES } from "../messages";
import styles from "./CaptureStrip.module.css";
import { CAPTURE_MESSAGES } from "./messages";

export interface CaptureStripProps {
  /** A new food offers every way in; an existing one only the ways to update it. */
  readonly mode: "new" | "edit";
  /** Opens the one photo screen (bar code, label, product; camera or gallery; or the code typed). */
  readonly onPhoto: () => void;
  /** Opens the «Fill in with AI» sheet over the editor (describe the food, then USDA or Gemini). */
  readonly onAiFill: () => void;
}

/**
 * Every way to start a food, in one compact strip at the top of the editor: the photo screen (bar code, label or product, with
 * the typed code inside it) and «Fill in with AI» (one entry: the sheet asks what to describe and which source to use).
 */
export function CaptureStrip({ mode, onPhoto, onAiFill }: CaptureStripProps) {
  const t = useCatalog(CAPTURE_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  const glyph = (name: IconName) => (
    <span className={styles["glyph"]} aria-hidden="true">
      <Icon name={name} />
    </span>
  );
  return (
    <section className={styles["root"]} aria-label={t(mode === "new" ? "strip.titleNew" : "strip.titleEdit")}>
      <div className={styles["row"]}>
        <Button variant="tonal" onClick={onPhoto}>
          {glyph("camera")}
          {t("strip.photo")}
        </Button>
        <Button variant="tonal" onClick={onAiFill}>
          {glyph("sparkle")}
          {tf("form.aiFill")}
        </Button>
      </div>
    </section>
  );
}
