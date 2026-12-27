import { Button, ActionBar, Section } from "@sinew/ui";
import { useState } from "react";
import { SupportDetail } from "../../components/SupportDetail";
import { useCatalog } from "../../i18n/catalog";
import { numberFormat } from "../../i18n/intl";
import { useLocale } from "../../i18n/LocaleProvider";
import { useFlow } from "./flow";
import styles from "./Import.module.css";
import { fill, IMPORT_MESSAGES } from "./messages";

/** Take the last import back, with an explicit second tap. It is offered as long as the way back is kept on this device: also after leaving the page. */
export function UndoSection() {
  const t = useCatalog(IMPORT_MESSAGES);
  const { locale } = useLocale();
  const { undo, undoImport } = useFlow();
  const [asking, setAsking] = useState(false);
  const number = numberFormat(locale);
  if (undo.status === "unavailable") return null;
  if (undo.status === "running") return <p className={styles["lead"]} role="status">{t("report.undoRunning")}</p>;
  if (undo.status === "done") {
    const s = undo.summary;
    return (
      <p className={styles["lead"]} role="status">
        {fill(t("report.undoDone"), { removed: number.format(s.removed), restored: number.format(s.restored), quarantine: number.format(s.quarantineRemoved + s.quarantineRestored) })}
        {s.keptEdited > 0 && ` ${fill(t("report.undoKept"), { n: number.format(s.keptEdited) })}`}
      </p>
    );
  }
  return (
    <Section title={t("report.undoTitle")} description={t("report.undoBody")}>
      {undo.status === "failed" && (
        <div className={styles["stack"]}>
          <p className={styles["error"]} role="status">{t("report.undoFailed")}</p>
          <SupportDetail detail={undo.reason} />
        </div>
      )}
      {asking ? (
        <ActionBar
          primary={<Button onClick={() => { setAsking(false); undoImport(); }}>{t("report.undoConfirm")}</Button>}
          tertiary={<Button variant="text" onClick={() => setAsking(false)}>{t("report.undoKeep")}</Button>}
        />
      ) : (
        <ActionBar secondary={<Button variant="tonal" onClick={() => setAsking(true)}>{t("report.undo")}</Button>} />
      )}
    </Section>
  );
}
