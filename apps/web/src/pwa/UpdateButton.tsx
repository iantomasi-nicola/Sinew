import { useSyncExternalStore } from "react";
import { Icon } from "../icons/Icon";
import { useCatalog } from "../i18n/catalog";
import { UPDATE_MESSAGES } from "./update-messages";
import styles from "./UpdateButton.module.css";
import type { UpdateStore } from "./update-store";

/** A refresh button (`inPage`: the one in «More», always drawn with its words, whatever the width). It checks for a new version; when one is waiting it expands to "Update" in the accent colour. */
export function UpdateButton({ store, inPage = false }: { readonly store: UpdateStore; readonly inPage?: boolean }) {
  const t = useCatalog(UPDATE_MESSAGES);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const ready = state === "ready";
  const label = ready ? t("update.apply") : state === "checking" ? t("update.checking") : state === "uptodate" ? t("update.uptodate") : state === "error" ? t("update.error") : null;
  return (
    <button
      type="button"
      className={[styles["button"], ready ? styles["ready"] : "", inPage ? styles["page"] : ""].filter(Boolean).join(" ")}
      aria-label={label ?? t("update.check")}
      aria-busy={state === "checking"}
      onClick={() => void (ready ? store.apply() : store.check())}
    >
      <span className={state === "checking" ? styles["spin"] : undefined}>
        <Icon name="refresh" />
      </span>
      {label !== null && state !== "checking" && <span className={styles["label"]} role="status">{label}</span>}
    </button>
  );
}
