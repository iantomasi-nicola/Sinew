import { EmptyState, List, ListItem, PageHeader } from "@sinew/ui";
import { BackLink } from "../../components/BackLink";
import { useCatalog } from "../../i18n/catalog";
import { useFormat } from "./format";
import { ICU_MESSAGES, type IcuKey } from "./messages";
import { WithIcuData } from "./WithIcuData";

/** `/intervals/planned` — the workouts of the intervals.icu calendar, soonest first. Read only. */
export function Planned() {
  const t = useCatalog(ICU_MESSAGES);
  const format = useFormat(ICU_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/intervals">{t("icu.back")}</BackLink>} title={t("planned.title")} subtitle={t("planned.lead")} />
      <WithIcuData>
        {({ planned }) =>
          planned.length === 0 ? (
            <EmptyState title={t("planned.empty")}>{t("planned.emptyBody")}</EmptyState>
          ) : (
            <List label={t("planned.title")}>
              {planned.map((w) => (
                <ListItem
                  key={w.id}
                  title={w.title}
                  description={[format.day(w.day) + (w.startTime === undefined ? "" : ` ${w.startTime}`), format.sport(w.sport)].join(" · ")}
                  value={w.durationSeconds === undefined ? t("planned.noDuration") : format.duration(w.durationSeconds)}
                  valueNote={t(`sync.${w.sync}` as IcuKey)}
                />
              ))}
            </List>
          )
        }
      </WithIcuData>
    </>
  );
}
