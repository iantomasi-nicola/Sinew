import { Callout, Card, ErrorState, PageHeader, Skeleton } from "@sinew/ui";
import { useCallback, useEffect, useState } from "react";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { readScaleSecrets, type ScaleSecrets } from "./credentials";
import { CompositionSection } from "./CompositionSection";
import { KeySection } from "./KeySection";
import { SCALE_MESSAGES } from "./messages";
import styles from "./Scale.module.css";
import { WeighSection } from "./WeighSection";

type Secrets = { readonly phase: "loading" } | { readonly phase: "unreadable" } | { readonly phase: "ready"; readonly secrets: ScaleSecrets };

/** `/settings/scale` — the key of the scale, the listening and the one-tap save of a weighing. */
export function Scale() {
  const t = useCatalog(SCALE_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/settings">{t("scale.back")}</BackLink>} title={t("scale.title")} subtitle={t("scale.subtitle")} />
      <WithRuntime>{(runtime) => <ScaleBody runtime={runtime} />}</WithRuntime>
    </>
  );
}

function ScaleBody({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(SCALE_MESSAGES);
  const [state, setState] = useState<Secrets>({ phase: "loading" });
  const reload = useCallback(async (): Promise<void> => {
    try {
      setState({ phase: "ready", secrets: await readScaleSecrets(runtime.data.store) });
    } catch {
      setState({ phase: "unreadable" });
    }
  }, [runtime]);
  useEffect(() => {
    void reload();
  }, [reload]);

  if (state.phase === "loading") return <Skeleton height="12rem" />;
  if (state.phase === "unreadable") return <ErrorState title={t("scale.key.unreadable")} />;
  const key = <KeySection store={runtime.data.store} secrets={state.secrets} reload={reload} />;
  const weigh = <WeighSection runtime={runtime} secrets={state.secrets} />;
  const saved = state.secrets.key !== null;
  return (
    <div className={styles["page"]}>
      {saved ? <Card>{weigh}</Card> : <Card>{key}</Card>}
      {saved ? key : <Card>{weigh}</Card>}
      <Card>
        <CompositionSection runtime={runtime} />
      </Card>
      <Callout title={t("scale.unproven.title")}>{t("scale.unproven.body")}</Callout>
    </div>
  );
}
