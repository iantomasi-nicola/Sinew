import { useSyncExternalStore } from "react";
import { useCatalog } from "../i18n/catalog";
import { UPDATE_MESSAGES } from "./update-messages";
import styles from "./UpdateButton.module.css";
import type { UpdateStore } from "./update-store";

/** Drawn here, not in the shared icon set, so the initial bundle does not carry it. */
const REFRESH = "M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35Z";

/** A refresh button. It checks for a new version; when one is waiting it expands to "Update" in the accent colour. */
export function UpdateButton({ store }: { readonly store: UpdateStore }) {
  const t = useCatalog(UPDATE_MESSAGES);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const ready = state === "ready";
  const label = ready ? t("update.apply") : state === "checking" ? t("update.checking") : state === "uptodate" ? t("update.uptodate") : state === "error" ? t("update.error") : null;
  return (
    <button
      type="button"
      className={ready ? `${styles["button"]} ${styles["ready"]}` : styles["button"]}
      aria-label={label ?? t("update.check")}
      aria-busy={state === "checking"}
      onClick={() => void (ready ? store.apply() : store.check())}
    >
      <span className={state === "checking" ? styles["spin"] : undefined}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
          <path d={REFRESH} />
        </svg>
      </span>
      {label !== null && state !== "checking" && <span className={styles["label"]} role="status">{label}</span>}
    </button>
  );
}
