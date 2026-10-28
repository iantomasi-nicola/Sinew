import { exportBackup, readStorageStatus, requestPersistentStorage, type QuarantineEntry, type StorageStatus } from "@sinew/data";
import { ActionBar, Button, Disclosure, ErrorState, Facts, List, ListItem } from "@sinew/ui";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { WithRuntime } from "../data/Ready";
import type { AppRuntime } from "../data/types";
import { useCatalog } from "../i18n/catalog";
import { DATA_MESSAGES } from "../i18n/data-messages";
import { useLocale } from "../i18n/LocaleProvider";
import page from "./Page.module.css";

/** Hands a text to the browser as a file the person saves. */
function download(text: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

const megabytes = (bytes: number, locale: string): string => `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / 1_000_000)} MB`;

/** Settings › Data: where the data lives, a backup to keep, and what was discarded. Closed until opened. */
export function SettingsData() {
  const t = useCatalog(DATA_MESSAGES);
  return (
    <Disclosure title={t("data.title")}>
      <WithRuntime>{(runtime) => <DataBody runtime={runtime} />}</WithRuntime>
    </Disclosure>
  );
}

function DataBody({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(DATA_MESSAGES);
  const { locale } = useLocale();
  const navigate = useNavigate();
  const [records, setRecords] = useState<number | null>(null);
  const [status, setStatus] = useState<StorageStatus | null>(null);
  const [denied, setDenied] = useState(false);
  const [quarantine, setQuarantine] = useState<readonly QuarantineEntry[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportResult, setExportResult] = useState<"done" | "failed" | null>(null);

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
      const text = await exportBackup(runtime.data.ctx);
      download(text, `sinew-backup-${new Date(runtime.data.ctx.now()).toISOString().slice(0, 10)}.json`);
      setExportResult("done");
    } catch {
      setExportResult("failed");
    } finally {
      setExporting(false);
    }
  }

  const storageText = status === null || status.persistent === null ? "data.storageUnknown" : status.persistent ? "data.storageProtected" : "data.storageUnprotected";

  return (
    <>
      {!runtime.durable && <ErrorState title={t("data.memoryTitle")}>{t("data.memoryBody")}</ErrorState>}
      <Facts
        items={[
          { label: t("data.records"), value: records ?? "…" },
          ...(status !== null && status.usageBytes !== null && status.quotaBytes !== null
            ? [{ label: t("data.usage"), value: `${megabytes(status.usageBytes, locale)} / ${megabytes(status.quotaBytes, locale)}` }]
            : []),
          { label: t("data.storage"), value: t(storageText) },
        ]}
      />
      {denied && <p className={page["lead"]}>{t("data.protectDenied")}</p>}
      <ActionBar
        primary={
          <Button busy={exporting} onClick={() => void save()}>
            {exporting ? t("data.exportBusy") : t("data.export")}
          </Button>
        }
        secondary={
          <>
            {status?.persistent === false && (
              <Button variant="tonal" onClick={() => void protect()}>
                {t("data.protect")}
              </Button>
            )}
            <Button variant="tonal" onClick={() => void navigate("/settings/restore")}>
              {t("data.import")}
            </Button>
          </>
        }
      />
      <p className={page["lead"]} role="status">
        {exportResult === "done" ? t("data.exported") : exportResult === "failed" ? t("data.exportFailed") : t("data.exportHint")}
      </p>
      {quarantine.length > 0 && (
        <Disclosure title={`${t("data.quarantine")} (${quarantine.length})`}>
          <p className={page["lead"]}>{t("data.quarantineBody")}</p>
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
    </>
  );
}
