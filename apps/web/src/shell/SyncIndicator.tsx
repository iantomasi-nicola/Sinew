import { VisuallyHidden } from "@sinew/ui";
import { Link } from "react-router";
import { useAppData, useSyncSnapshot, type AppDataState } from "../data/AppData";
import { INDICATOR_TONE, indicatorKind, type IndicatorKind } from "../data/indicator";
import { useCatalog } from "../i18n/catalog";
import { DATA_MESSAGES } from "../i18n/data-messages";
import styles from "./SyncIndicator.module.css";

function Pill({ kind }: { readonly kind: IndicatorKind }) {
  const t = useCatalog(DATA_MESSAGES);
  return (
    <Link to="/account" className={styles["pill"] ?? ""} data-tone={INDICATOR_TONE[kind]} data-kind={kind}>
      <span className={styles["dot"]} aria-hidden="true" />
      <span role="status">{t(`sync.${kind}`)}</span>
      <VisuallyHidden>{t("sync.open")}</VisuallyHidden>
    </Link>
  );
}

function Ready({ state }: { readonly state: Extract<AppDataState, { phase: "ready" }> }) {
  const snapshot = useSyncSnapshot(state.runtime);
  return <Pill kind={indicatorKind(state, snapshot)} />;
}

/** «Is my data safe?» in one glance, always in the same place; it opens the Account screen, where the state is explained and fixed. */
export function SyncIndicator() {
  const state = useAppData();
  return state.phase === "ready" ? <Ready state={state} /> : <Pill kind={indicatorKind(state, null)} />;
}
