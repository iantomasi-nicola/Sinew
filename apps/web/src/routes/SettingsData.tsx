import { readStorageStatus, requestPersistentStorage, type QuarantineEntry, type StorageStatus } from "@sinew/data";
import { ActionBar, Button, buttonClassName, ConfirmAction, Disclosure, ErrorState, Facts, List, ListItem, QuietRow } from "@sinew/ui";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { sharedPhotoLocal } from "../features/foods/photo/browser";
import { PhotoCloudNotice } from "../features/foods/photo/PhotoCloudNotice";
import { PhotoScope, usePhotoStatus } from "../features/foods/photo/PhotoScope";
import { saveBackup, saveFullBackup } from "../data/backup-actions";
import { SyncQuotaNotice } from "../features/backup/SyncQuotaNotice";
import { lastBackupKey, REASON_KEY, useBackup } from "../features/backup/useBackup";
import { eraseDevice } from "../data/erase";
import { WithRuntime } from "../data/Ready";
import type { AppRuntime } from "../data/types";
import { useCatalog } from "../i18n/catalog";
import { DATA_MESSAGES } from "../i18n/data-messages";
import { useLocale } from "../i18n/LocaleProvider";
import page from "./Page.module.css";
import { numberFormat } from "../i18n/intl";

const megabytes = (bytes: number, locale: string): string => `${numberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / 1_000_000)} MB`;

/** Settings › Data: where the data lives, a backup to keep, and what was discarded. Closed until opened. */
export function SettingsData() {
  const t = useCatalog(DATA_MESSAGES);
  return (
    <>
      <SyncQuotaNotice />
      <Disclosure title={t("data.title")}>
        <WithRuntime>{(runtime) => <PhotoScope runtime={runtime}><DataBody runtime={runtime} /></PhotoScope>}</WithRuntime>
      </Disclosure>
    </>
  );
}

function DataBody({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(DATA_MESSAGES);
  const { locale } = useLocale();
  const { room } = usePhotoStatus();
  const backup = useBackup(runtime);
  const [records, setRecords] = useState<number | null>(null);
  const [status, setStatus] = useState<StorageStatus | null>(null);
  const [denied, setDenied] = useState(false);
  const [quarantine, setQuarantine] = useState<readonly QuarantineEntry[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportResult, setExportResult] = useState<"done" | "failed" | null>(null);
  const [fullResult, setFullResult] = useState<{ readonly images: number; readonly missing: number; readonly fetched: number } | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    const [all, storage, held] = await Promise.all([runtime.data.store.allRecords(), readStorageStatus(runtime.storage), runtime.data.store.listQuarantine()]);
    setRecords(all.filter((r) => !r.deleted).length);
    setStatus(storage);
    setQuarantine(held);
  }, [runtime]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function protect(): Promise<void> {
    const after = await requestPersistentStorage(runtime.storage);
    setStatus(after);
    setDenied(after.persistent !== true);
  }

  async function save(): Promise<void> {
    setExporting(true);
    setExportResult(null);
    try {
      await saveBackup(runtime);
      backup.refresh();
      setExportResult("done");
    } catch {
      setExportResult("failed");
    } finally {
      setExporting(false);
    }
  }

  async function saveFull(): Promise<void> {
    setExporting(true);
    setExportResult(null);
    setFullResult(null);
    try {
      setFullResult(await saveFullBackup(runtime));
      backup.refresh();
      setExportResult("done");
    } catch {
      setExportResult("failed");
    } finally {
      setExporting(false);
    }
  }

  const storageText = status === null || status.persistent === null ? "data.storageUnknown" : status.persistent ? "data.storageProtected" : "data.storageUnprotected";

  const storageWhy = status === null || status.persistent === null ? "data.storageWhyUnknown" : status.persistent ? "data.storageWhyProtected" : "data.storageWhyUnprotected";

  return (
    <>
      {!runtime.durable && <ErrorState title={t("data.memoryTitle")}>{t("data.memoryBody")}</ErrorState>}
      <Facts
        items={[
          { label: t("data.records"), value: records ?? "…" },
          ...(status !== null && status.usageBytes !== null && status.quotaBytes !== null
            ? [{ label: t("data.usage"), value: `${megabytes(status.usageBytes, locale)} / ${megabytes(status.quotaBytes, locale)}` }]
            : []),
          ...(room === null ? [] : [{ label: t("data.photosCloud"), value: `${megabytes(room.usedBytes, locale)} / ${megabytes(room.quotaBytes, locale)}` }]),
          { label: t("data.storage"), value: t(storageText) },
        ]}
      />
      <PhotoCloudNotice />
      <p className={page["lead"]}>{t(storageWhy)}</p>
      <p className={page["lead"]}>
        {t(lastBackupKey(backup.days)).replace("{n}", String(backup.days ?? ""))}
        {backup.reason !== null && ` · ${t(REASON_KEY[backup.reason])}`}
      </p>
      {denied && <p className={page["lead"]}>{t("data.protectDenied")}</p>}
      <ActionBar
        primary={
          <Button busy={exporting} onClick={() => void save()}>
            {exporting ? t("data.exportBusy") : t("data.export")}
          </Button>
        }
        secondary={
          <>
            <Button variant="tonal" busy={exporting} onClick={() => void saveFull()}>
              {t("data.exportFull")}
            </Button>
            {status?.persistent === false && (
              <Button variant="tonal" onClick={() => void protect()}>
                {t("data.protect")}
              </Button>
            )}
          </>
        }
      />
      <p className={page["lead"]} role="status">
        {exportResult === "done"
          ? fullResult === null
            ? t("data.exported")
            : `${t("data.exportedFull")} ${fullResult.images}${fullResult.fetched > 0 ? ` (${fullResult.fetched} ${t("data.exportedFullFetched")})` : ""}${fullResult.missing > 0 ? ` · ${fullResult.missing} ${t("data.exportedFullMissing")}` : ""}`
          : exportResult === "failed"
            ? t("data.exportFailed")
            : t("data.exportHint")}
      </p>
      <QuietRow>
        <Link to="/settings/restore">{t("data.import")}</Link>
      </QuietRow>
      <QuietRow>
        <Link to="/settings/keys">{t("data.keys")}</Link>
      </QuietRow>
      <QuietRow>
        <Link to="/settings/export">{t("data.exportTables")}</Link>
      </QuietRow>
      <QuietRow>
        <Link to="/settings/history">{t("data.history")}</Link>
      </QuietRow>
      {quarantine.length > 0 && (
        <Disclosure title={`${t("data.quarantine")} (${quarantine.length})`}>
          <p className={page["lead"]}>{t("data.quarantineBody")}</p>
          <Link className={buttonClassName("tonal")} to="/settings/import/quarantine">
            {t("data.quarantineReview")}
          </Link>
          <List>
            {quarantine.slice(0, 50).map((entry) => (
              <ListItem
                key={entry.id}
                title={`${entry.code === "invalid-record" ? t("data.quarantineRow") : t("data.quarantineFile")} · ${entry.source === "remote" ? t("data.quarantineCloud") : t("data.quarantineBackup")}`}
                description={entry.reason}
              />
            ))}
          </List>
        </Disclosure>
      )}
      <EraseDevice runtime={runtime} />
    </>
  );
}

/** The way out: nothing of the person stays on the device. The page starts again from the first screen, because what is open still holds the old data. */
function EraseDevice({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(DATA_MESSAGES);
  const [unsynced, setUnsynced] = useState(0);
  const [state, setState] = useState<"idle" | "working" | "failed">("idle");

  useEffect(() => {
    void runtime.data.store.outbox().then((waiting) => setUnsynced(waiting.length));
  }, [runtime]);

  async function erase(): Promise<void> {
    setState("working");
    try {
      await eraseDevice(runtime, sharedPhotoLocal());
      window.location.assign("/");
    } catch {
      setState("failed");
    }
  }

  return (
    <Disclosure title={t("data.erase")} flush>
      <p className={page["lead"]}>{t("data.eraseBody")}</p>
      {unsynced > 0 && (
        <p className={page["lead"]}>
          {t("data.eraseUnsynced")} {unsynced}
        </p>
      )}
      {state === "working" ? (
        <p className={page["lead"]} role="status">
          {t("data.eraseBusy")}
        </p>
      ) : (
        // In a block of its own, like everywhere else this component is used: as a grid child the button was stretched over the whole width and its word centred.
        <div>
          <ConfirmAction label={t("data.eraseStart")} prompt={t("data.erasePrompt")} confirmLabel={t("data.eraseConfirm")} cancelLabel={t("data.eraseCancel")} onConfirm={() => void erase()} />
        </div>
      )}
      {state === "failed" && <ErrorState title={t("data.eraseFailed")} />}
    </Disclosure>
  );
}
