import { ErrorState, Skeleton } from "@sinew/ui";
import type { ReactNode } from "react";
import { WithRuntime } from "../../data/Ready";
import { useCatalog } from "../../i18n/catalog";
import { useIcuData, type IcuData } from "./data";
import { ICU_MESSAGES } from "./messages";
import type { AppRuntime } from "../../data/types";

function Loaded({ runtime, children }: { readonly runtime: AppRuntime; readonly children: (data: IcuData) => ReactNode }) {
  const t = useCatalog(ICU_MESSAGES);
  const state = useIcuData(runtime);
  if (state.status === "loading") return <Skeleton height="12rem" />;
  if (state.status === "failed") return <ErrorState retry title={t("icu.failedLoad")}>{t("icu.failedLoadBody")}</ErrorState>;
  return <>{children(state.data)}</>;
}

/** The records read from intervals.icu, once the data layer is open and they are loaded. */
export function WithIcuData({ children }: { readonly children: (data: IcuData, runtime: AppRuntime) => ReactNode }) {
  return <WithRuntime>{(runtime) => <Loaded runtime={runtime}>{(data) => children(data, runtime)}</Loaded>}</WithRuntime>;
}
