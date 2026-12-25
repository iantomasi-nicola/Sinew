import { Chevron, EmptyState, List, ListItem, PageHeader } from "@sinew/ui";
import { Link } from "react-router";
import { BackLink } from "../../components/BackLink";
import { useCatalog } from "../../i18n/catalog";
import { useFormat } from "./format";
import styles from "./Icu.module.css";
import { ICU_MESSAGES } from "./messages";
import { WithIcuData } from "./WithIcuData";

const clock = (minute: number): string => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** `/intervals/activities` — the sessions already done, newest first. */
export function Activities() {
  const t = useCatalog(ICU_MESSAGES);
  const format = useFormat(ICU_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/intervals">{t("icu.back")}</BackLink>} title={t("activities.title")} subtitle={t("activities.lead")} />
      <WithIcuData>
        {({ activities }) =>
          activities.length === 0 ? (
            <EmptyState title={t("activities.empty")}>{t("activities.emptyBody")}</EmptyState>
          ) : (
            <div className={styles["stack"]}>
              <List label={t("activities.title")}>
                {activities.map((a) => {
                  const facts = [
                    format.day(a.day) + (a.startMinute === undefined ? "" : ` ${clock(a.startMinute)}`),
                    format.duration(a.durationSeconds),
                    ...(a.distanceMeters === undefined ? [] : [format.distance(a.distanceMeters)]),
                    ...(a.avgHeartRate === undefined ? [] : [`${format.number(a.avgHeartRate, 0)} ${t("unit.bpm")}`]),
                  ];
                  return (
                    <ListItem
                      key={a.id}
                      title={a.externalId === undefined ? format.sport(a.sport) : <Link to={`/intervals/activities/${a.id}`}>{format.sport(a.sport)}</Link>}
                      {...(a.externalId === undefined ? {} : { action: <Chevron /> })}
                      description={facts.join(" · ")}
                      {...(a.energyKcal === undefined ? {} : { value: format.number(a.energyKcal, 0), valueNote: t("activities.kcal") })}
                    />
                  );
                })}
              </List>
              <p className={styles["note"]}>{t("activities.note")}</p>
            </div>
          )
        }
      </WithIcuData>
    </>
  );
}
