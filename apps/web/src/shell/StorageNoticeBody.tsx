import { ActionBar, Button, ErrorState } from "@sinew/ui";
import { useState } from "react";
import { saveBackup } from "../data/backup-actions";
import { storageAlert } from "../data/storage-alert";
import type { AppRuntime } from "../data/types";
import { browserService } from "../features/foods/photo/PhotoScope";
import { useCatalog } from "../i18n/catalog";
import { DATA_MESSAGES, type DataKey } from "../i18n/data-messages";
import { useLocale } from "../i18n/LocaleProvider";
import { numberFormat } from "../i18n/intl";
import styles from "./StorageNoticeBody.module.css";

type Outcome = { readonly key: DataKey; readonly extra?: string } | null;

/**
 * «The device is out of space», on every screen, until a write goes through again. The store refused the change whole, so
 * nothing is half saved; the three actions are the ways out: keep the data safe (backup), make room, check again.
 */
export function StorageNoticeBody({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(DATA_MESSAGES);
  const { locale } = useLocale();
  const [busy, setBusy] = useState<"export" | "free" | "retry" | null>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);

  async function run(kind: "export" | "free" | "retry", work: () => Promise<Outcome>): Promise<void> {
    setBusy(kind);
    try {
      setOutcome(await work());
    } catch {
      setOutcome({ key: kind === "export" ? "data.exportFailed" : "space.still" });
    } finally {
      setBusy(null);
    }
  }

  const exportBackup = (): Promise<void> =>
    run("export", async () => {
      await saveBackup(runtime);
      return { key: "space.exported" };
    });

  const free = (): Promise<void> =>
    run("free", async () => {
      const freed = await browserService(runtime).freeCache();
      if (freed.count === 0) return { key: "space.nothing" };
      storageAlert.clear();
      return { key: "space.freed", extra: `${freed.count} · ${numberFormat(locale, { maximumFractionDigits: 1 }).format(freed.bytes / 1_000_000)} MB` };
    });

  // A write that goes through proves there is room: the store clears the notice by itself. A refused one leaves it up.
  const retry = (): Promise<void> =>
    run("retry", async () => {
      await runtime.data.store.setSecret("probe", "1");
      await runtime.data.store.deleteSecret("probe");
      return null;
    });

  return (
    <div className={styles["notice"]}>
      <ErrorState
        title={t("space.title")}
        action={
          <ActionBar
            primary={
              <Button busy={busy === "export"} onClick={() => void exportBackup()}>
                {t("space.export")}
              </Button>
            }
            secondary={
              <>
                <Button variant="tonal" busy={busy === "free"} onClick={() => void free()}>
                  {t("space.free")}
                </Button>
                <Button variant="tonal" busy={busy === "retry"} onClick={() => void retry()}>
                  {t("space.retry")}
                </Button>
              </>
            }
          />
        }
      >
        {t("space.body")}
      </ErrorState>
      <p className={styles["result"]} role="status">
        {outcome === null ? "" : `${t(outcome.key)}${outcome.extra === undefined ? "" : ` ${outcome.extra}`}`}
      </p>
    </div>
  );
}
