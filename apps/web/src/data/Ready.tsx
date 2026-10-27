import { ErrorState, Skeleton } from "@sinew/ui";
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
  if (state.phase === "failed") return <ErrorState title={t("account.failed")}>{t("account.failedBody")}</ErrorState>;
  return <>{children(state.runtime)}</>;
}
