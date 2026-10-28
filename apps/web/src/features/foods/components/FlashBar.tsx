import { Button } from "@sinew/ui";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import type { AppRuntime } from "../../../data/types";
import { useCatalog } from "../../../i18n/catalog";
import { readFlash, restoreRecords } from "../lib/flash";
import styles from "../Foods.module.css";
import { FOODS_MESSAGES } from "../messages";

/** «Saved», or «deleted» with the way back. It lives in the navigation state, so it is gone once dismissed or left. */
export function FlashBar({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(FOODS_MESSAGES);
  const location = useLocation();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);
  const flash = readFlash(location.state);
  if (flash === null) return null;

  const clear = (): void => void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  async function undo(): Promise<void> {
    if (flash?.kind !== "deleted") return;
    if (await restoreRecords(runtime, flash.restore)) clear();
    else setFailed(true);
  }

  return (
    <p className={styles["notice"]} role="status">
      <span className={styles["noticeText"]}>
        {flash.kind === "saved" ? `${t("flash.saved")} «${flash.name}»` : `${t("flash.deleted")} «${flash.name}»`}
        {failed && ` · ${t("flash.undoFailed")}`}
      </span>
      {flash.kind === "deleted" && (
        <Button variant="tonal" onClick={() => void undo()}>
          {t("flash.undo")}
        </Button>
      )}
      <Button variant="text" onClick={clear}>
        {t("flash.dismiss")}
      </Button>
    </p>
  );
}
