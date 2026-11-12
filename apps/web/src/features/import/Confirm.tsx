import { exportBackup } from "@sinew/data";
import { ActionBar, Button, buttonClassName, Card, List, ListItem } from "@sinew/ui";
import { useState } from "react";
import { Link, Navigate } from "react-router";
import { download } from "../../components/download";
import { useCatalog } from "../../i18n/catalog";
import { useFlow } from "./flow";
import styles from "./Import.module.css";
import { fill, IMPORT_MESSAGES } from "./messages";

/** `/import/confirm` — step 3: the one explicit choice. Nothing is written before this button. */
export function Confirm() {
  const flow = useFlow();
  if (flow.plan === null) return <Navigate to="/import" replace state={{ lost: true }} />;
  return <ConfirmBody targets={flow.plan.settings.chosen !== null ? flow.plan.settings.tolerancePercent : null} total={flow.plan.records.length} quarantined={flow.plan.quarantine.length} photos={flow.plan.photos.length} />;
}

function ConfirmBody({ total, quarantined, photos, targets }: { readonly targets: number | null; readonly total: number; readonly quarantined: number; readonly photos: number }) {
  const t = useCatalog(IMPORT_MESSAGES);
  const flow = useFlow();
  const [backup, setBackup] = useState<"idle" | "busy" | "done" | "failed">("idle");

  async function saveBackup(): Promise<void> {
    setBackup("busy");
    try {
      const text = await exportBackup(flow.runtime.data.ctx);
      download(text, `sinew-backup-${new Date(flow.runtime.data.ctx.now()).toISOString().slice(0, 10)}.json`);
      setBackup("done");
    } catch {
      setBackup("failed");
    }
  }

  const summary = flow.check.status === "ready" ? flow.check.summary : null;
  return (
    <div className={styles["stack"]}>
      <h2 className={styles["heading"]}>{t("confirm.title")}</h2>
      {summary !== null && <p className={styles["lead"]}>{fill(t("confirm.lead"), { created: summary.created, updated: summary.updated })}</p>}
      <Card>
        <div className={styles["stack"]}>
          <h3 className={styles["heading"]}>{t("confirm.points")}</h3>
          <ul className={styles["points"]}>
            <li>{t("confirm.pointRepeat")}</li>
            <li>{t("confirm.pointKeep")}</li>
            <li>{fill(t("confirm.pointQuarantine"), { count: quarantined })}</li>
            <li>{t("confirm.pointFile")}</li>
            {targets !== null && <li>{fill(t(targets === 0 ? "confirm.pointTargetsExact" : "confirm.pointTargets"), { percent: targets })}</li>}
            {photos > 0 && <li>{fill(t("confirm.pointPhotos"), { count: photos })}</li>}
            <li>{t("confirm.pointLocal")}</li>
          </ul>
        </div>
      </Card>
      <List>
        <ListItem
          title={t("confirm.backup")}
          description={backup === "done" ? t("confirm.backupDone") : t("confirm.backupHint")}
          action={
            <Button variant="tonal" busy={backup === "busy"} onClick={() => void saveBackup()}>
              {t("confirm.backupButton")}
            </Button>
          }
        />
      </List>
      <ActionBar
        sticky
        primary={<Button onClick={flow.start}>{fill(t("confirm.go"), { count: total })}</Button>}
        tertiary={
          <Link className={buttonClassName("text")} to="/import/preview">
            {t("confirm.back")}
          </Link>
        }
      />
    </div>
  );
}
