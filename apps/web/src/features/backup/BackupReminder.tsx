import { Button } from "@sinew/ui";
import { useState } from "react";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { DATA_CORE } from "../../i18n/data-messages-core";
import { lastBackupKey, REASON_KEY, useBackup, type BackupDeps } from "./useBackup";
import styles from "./BackupReminder.module.css";

/**
 * One quiet line on Today: how old the last backup is and, only when it is time (never made, old with changes since, or an
 * update about to arrive), a one-tap «Export full backup». «Not now» hides it for a few days. Nothing when all is well.
 */
export function BackupReminder({ runtime, deps }: { readonly runtime: AppRuntime; readonly deps?: BackupDeps }) {
  const t = useCatalog(DATA_CORE);
  const backup = useBackup(runtime, deps);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<"done" | "failed" | null>(null);

  async function save(): Promise<void> {
    setBusy(true);
    try {
      // Loaded on the tap: the export (and the photo store it reads) is not needed to paint Today.
      const { saveFullBackup } = await import("../../data/backup-actions");
      await saveFullBackup(runtime);
      setResult("done");
      backup.refresh();
    } catch {
      setResult("failed");
    } finally {
      setBusy(false);
    }
  }

  if (result === "done") return <p className={styles["row"]} role="status">{t("bk.done")}</p>;
  if (backup.reason === null) return null;
  const last = t(lastBackupKey(backup.days)).replace("{n}", String(backup.days ?? ""));
  return (
    <section className={styles["row"]} aria-label={last}>
      <p className={styles["text"]}>
        <span className={styles["last"]}>{last}</span>
        <span>{t(REASON_KEY[backup.reason])}</span>
        {result === "failed" && <span role="status">{t("data.exportFailed")}</span>}
      </p>
      <div className={styles["actions"]}>
        <Button variant="tonal" busy={busy} onClick={() => void save()}>
          {t("bk.do")}
        </Button>
        {backup.reason !== "before-update" && (
          <Button variant="text" onClick={backup.snooze}>
            {t("bk.later")}
          </Button>
        )}
      </div>
    </section>
  );
}
