import { Button, ErrorState, Skeleton } from "@sinew/ui";
import type { ReactNode } from "react";
import { useCatalog } from "../i18n/catalog";
import { DATA_MESSAGES } from "../i18n/data-messages";
import { useAppData } from "./AppData";
import type { AppRuntime } from "./types";

/** Shows a screen once the data layer is open: a placeholder while it starts, and a plain message if it did not. */
export function WithRuntime({ children }: { readonly children: (runtime: AppRuntime) => ReactNode }) {
  const t = useCatalog(DATA_MESSAGES);
  const state = useAppData();
  if (state.phase === "loading") return <Skeleton />;
  if (state.phase === "failed") {
    // A reload is the right next step for both causes the person can act on: an updated app, or the other tabs closed.
    const reload = <Button onClick={() => window.location.reload()}>{t("account.reload")}</Button>;
    if (state.code === "newer-than-code") return <ErrorState title={t("account.newer")} action={reload}>{t("account.newerBody")}</ErrorState>;
    if (state.code === "blocked") return <ErrorState title={t("account.blocked")} action={reload}>{t("account.blockedBody")}</ErrorState>;
    return <ErrorState title={t("account.failed")}>{t("account.failedBody")}</ErrorState>;
  }
  return <>{children(state.runtime)}</>;
}
