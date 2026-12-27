import { Button, Callout } from "@sinew/ui";
import { useState } from "react";
import { saveBackup } from "../../data/backup-actions";
import { useAppData, useSyncSnapshot } from "../../data/AppData";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { DATA_MESSAGES } from "../../i18n/data-messages";

/**
 * The cloud refused what this device sent because the account is full (SNW-5804). It stays on screen for as long as the refusal does,
 * not for a moment like a toast, and the way out that does not depend on the cloud is one tap away: a backup file.
 */
export function SyncQuotaNotice() {
  const state = useAppData();
  return state.phase === "ready" ? <Notice runtime={state.runtime} /> : null;
}

function Notice({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(DATA_MESSAGES);
  const { engine } = useSyncSnapshot(runtime);
  const [saved, setSaved] = useState<"done" | "failed" | null>(null);
  if (engine?.state !== "error" || engine.failure.code !== "quota-exceeded") return null;
  return (
    <Callout
      title={t("data.quotaTitle")}
      action={
        <Button
          variant="tonal"
          onClick={() =>
            void saveBackup(runtime).then(
              () => setSaved("done"),
              () => setSaved("failed"),
            )
          }
        >
          {t("data.quotaExport")}
        </Button>
      }
    >
      {t("data.quotaBody")}
      {saved !== null && <span role="status"> {t(saved === "done" ? "data.exported" : "data.exportFailed")}</span>}
    </Callout>
  );
}
