import { Button, Card, ActionBar, Disclosure, ErrorState } from "@sinew/ui";
import { useRef } from "react";
import { useLocation, useNavigate } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import { useFlow } from "./flow";
import { UndoSection } from "./UndoSection";
import styles from "./Import.module.css";
import { IMPORT_MESSAGES } from "./messages";

/** `/import` — step 1: pick the backup file. It is read on this device and never sent anywhere. */
export function Choose() {
  const t = useCatalog(IMPORT_MESSAGES);
  const flow = useFlow();
  const navigate = useNavigate();
  const lost = (useLocation().state as { readonly lost?: boolean } | null)?.lost === true;
  const picker = useRef<HTMLInputElement>(null);

  async function pick(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    // The same file chosen again must still fire a change.
    const chosen = await flow.choose(file);
    input.value = "";
    if (chosen) void navigate("/import/preview");
  }

  const problem = flow.problem;
  return (
    <div className={styles["stack"]}>
      <p className={styles["lead"]}>{t("choose.lead")}</p>
      {lost && problem === null && (
        <p className={styles["lead"]} role="status">
          {t("flow.lost")}
        </p>
      )}
      {/* The browser's own file button cannot be translated or styled: it stays hidden and this button opens it. */}
      <input ref={picker} hidden type="file" accept="application/json,.json" aria-label={t("choose.button")} onChange={(event) => void pick(event.target)} />
      <ActionBar
        primary={
          <Button busy={flow.reading} onClick={() => picker.current?.click()}>
            {flow.reading ? t("choose.reading") : t("choose.button")}
          </Button>
        }
        tertiary={
          flow.reading ? (
            <Button variant="text" onClick={flow.cancelReading}>
              {t("choose.cancel")}
            </Button>
          ) : undefined
        }
      />
      <p className={styles["note"]}>{t("choose.hint")}</p>
      <Disclosure title={t("choose.guide")}>
        <ol className={styles["note"]}>
          {(["choose.guide.1", "choose.guide.2", "choose.guide.3", "choose.guide.4", "choose.guide.5"] as const).map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ol>
      </Disclosure>
      {problem !== null && (
        <ErrorState title={t("choose.failedTitle")}>
          {problem.kind === "unreadable" ? t("choose.readFailed") : t(`choose.code.${problem.error.code}`)} {t("choose.kept")}
        </ErrorState>
      )}
      <UndoSection />
      <Card>
        <div className={styles["stack"]}>
          <h2 className={styles["heading"]}>{t("choose.safe")}</h2>
          <p className={styles["lead"]}>{t("choose.safeBody")}</p>
        </div>
      </Card>
    </div>
  );
}
