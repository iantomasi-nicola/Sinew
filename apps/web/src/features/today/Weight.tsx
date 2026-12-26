import type { IsoDate } from "@sinew/domain";
import { Section, Skeleton } from "@sinew/ui";
import { lazy, Suspense } from "react";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { TODAY_MESSAGES } from "./messages";
import { useReserved } from "./reserved";
import styles from "./Today.module.css";

/** The whole card is a chunk of its own (its field, texts, figures and saving), so Today's first paint does not carry it; its place is kept meanwhile. */
const WeightCard = lazy(() => import("./WeightCard"));

function Waiting() {
  const t = useCatalog(TODAY_MESSAGES);
  const reserved = useReserved("weight");
  return (
    <Section title={t("td.weight")}>
      <div className={styles["weightRoom"]} style={reserved.room} aria-busy="true">
        <Skeleton height="100%" />
      </div>
    </Section>
  );
}

/** The weight of the day: the card itself is `WeightCard`. */
export function Weight({ runtime, today }: { readonly runtime: AppRuntime; readonly today: IsoDate }) {
  return (
    <Suspense fallback={<Waiting />}>
      <WeightCard runtime={runtime} today={today} />
    </Suspense>
  );
}
