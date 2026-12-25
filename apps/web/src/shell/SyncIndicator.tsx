import { VisuallyHidden } from "@sinew/ui";
import { Link } from "react-router";
import { useAppData, useSyncSnapshot, type AppDataState } from "../data/AppData";
import { INDICATOR_TONE, indicatorKind, type IndicatorKind } from "../data/indicator";
import { useCatalog } from "../i18n/catalog";
import { DATA_CORE } from "../i18n/data-messages-core";
import styles from "./SyncIndicator.module.css";

function Pill({ kind }: { readonly kind: IndicatorKind }) {
  const t = useCatalog(DATA_CORE);
  return (
    // The live region wraps the link, so a change of state is announced while the link keeps the state in its name.
    <div role="status">
      <Link to="/account" className={styles["pill"] ?? ""} data-tone={INDICATOR_TONE[kind]} title={t(`sync.${kind}`)}>
        <span className={styles["dot"]} aria-hidden="true" />
        <span className={styles["pillText"]}>{t(`sync.${kind}`)}</span>
        <VisuallyHidden>{t("sync.open")}</VisuallyHidden>
      </Link>
    </div>
  );
}

function Ready({ state }: { readonly state: Extract<AppDataState, { phase: "ready" }> }) {
  const snapshot = useSyncSnapshot(state.runtime);
  const kind = indicatorKind(state, snapshot);
  // Without an account the data lives on this device and nothing is wrong: an always-on «Not linked» would be noise. The Account screen stays in the menu.
  return kind === "local" ? null : <Pill kind={kind} />;
}

/** «Is my data safe?» in one glance, always in the same place (absent while there is no account and nothing to say); it opens the Account screen, where the state is explained and fixed. */
export function SyncIndicator() {
  const state = useAppData();
  return state.phase === "ready" ? <Ready state={state} /> : <Pill kind={indicatorKind(state, null)} />;
}
