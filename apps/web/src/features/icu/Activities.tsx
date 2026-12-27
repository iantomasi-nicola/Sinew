import { conflictFields, isEdited, type Activity, type SyncedSession } from "@sinew/domain";
import { Chevron, EmptyState, List, ListItem, PageHeader, Skeleton } from "@sinew/ui";
import { Link } from "react-router";
import { BackLink } from "../../components/BackLink";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useFormat } from "./format";
import styles from "./Icu.module.css";
import { ICU_MESSAGES } from "./messages";
import { SESSION_CATALOG, sessionFacts, sessionTitle } from "./sessionText";
import { useSessions } from "./useSessions";
import { WithIcuData } from "./WithIcuData";

/** `/intervals/activities` — the sessions already done, newest first, each saying when the person changed it. */
export function Activities() {
  const t = useCatalog(ICU_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/intervals">{t("icu.back")}</BackLink>} title={t("activities.title")} subtitle={t("activities.lead")} />
      <WithIcuData>{({ activities }, runtime) => <Rows activities={activities} runtime={runtime} />}</WithIcuData>
    </>
  );
}

function Rows({ activities, runtime }: { readonly activities: readonly Activity[]; readonly runtime: AppRuntime }) {
  const t = useCatalog(ICU_MESSAGES);
  const format = useFormat(SESSION_CATALOG);
  const shared = useSessions(runtime);
  if (shared.status === "loading") return <Skeleton height="12rem" />;
  if (activities.length === 0) return <EmptyState title={t("activities.empty")}>{t("activities.emptyBody")}</EmptyState>;
  const byId = shared.status === "ready" ? shared.sessions.byId : new Map<string, SyncedSession>();
  return (
    <div className={styles["stack"]}>
      <List label={t("activities.title")}>
        {activities.map((a) => {
          const session = byId.get(a.id) ?? { activity: a, edits: {} };
          const title = sessionTitle(format, session);
          const facts = [
            sessionFacts(format, session),
            ...(a.avgHeartRate === undefined ? [] : [`${format.number(a.avgHeartRate, 0)} ${format.t("unit.bpm")}`]),
            ...(conflictFields(session).length > 0 ? [format.t("ss.inConflict")] : isEdited(session) ? [format.t("ss.edited")] : []),
          ];
          return (
            <ListItem
              key={a.id}
              title={a.externalId === undefined ? title : <Link to={`/intervals/activities/${a.id}`}>{title}</Link>}
              {...(a.externalId === undefined ? {} : { action: <Chevron /> })}
              description={facts.join(" · ")}
              {...(a.energyKcal === undefined ? {} : { value: format.number(a.energyKcal, 0), valueNote: t("activities.kcal") })}
            />
          );
        })}
      </List>
      <p className={styles["note"]}>{t("activities.note")}</p>
    </div>
  );
}
