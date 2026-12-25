import type { WellnessReading } from "@sinew/domain";
import { buttonClassName, EmptyState, List, ListItem, PageHeader, ProvenanceBadge, Section } from "@sinew/ui";
import { Link } from "react-router";
import { BackLink } from "../../components/BackLink";
import { useCatalog } from "../../i18n/catalog";
import { useFormat } from "./format";
import styles from "./Icu.module.css";
import { ICU_MESSAGES } from "./messages";
import { useIcuStatus } from "./useIcu";
import { WithIcuData } from "./WithIcuData";

/** Rows shown per section; the rest stays in the records, not on a phone screen. */
const SHOWN = 30;

/** `/intervals/wellness` — steps of the whole day, weight if switched on, and resting heart rate, HRV and sleep. */
export function Wellness() {
  const t = useCatalog(ICU_MESSAGES);
  const format = useFormat(ICU_MESSAGES);
  const { state } = useIcuStatus();
  const intervals = (r: WellnessReading | undefined): r is WellnessReading => r?.source === "intervals";
  return (
    <>
      <PageHeader back={<BackLink to="/intervals">{t("icu.back")}</BackLink>} title={t("wellness.title")} subtitle={t("wellness.lead")} />
      <WithIcuData>
        {({ steps, weighIns, wellness }) =>
          steps.length === 0 && weighIns.length === 0 && wellness.length === 0 && !state.importWeight ? (
            <EmptyState title={t("wellness.empty")}>{t("wellness.emptyBody")}</EmptyState>
          ) : (
            <div className={styles["stack"]}>
              <Section title={t("wellness.steps")} description={t("wellness.stepsNote")}>
                <List label={t("wellness.steps")}>
                  {steps.slice(0, SHOWN).map((s) => (
                    <ListItem key={s.id} title={format.day(s.day)} value={format.number(s.steps, 0)} valueNote={<ProvenanceBadge provenance="measured" label={t("wellness.measured")} />} />
                  ))}
                </List>
              </Section>
              <Section title={t("wellness.weight")}>
                {state.importWeight ? (
                  <List label={t("wellness.weight")}>
                    {weighIns.slice(0, SHOWN).map((w) => (
                      <ListItem key={w.id} title={format.day(w.day)} description={t("wellness.intervalsWeight")} value={`${format.number(w.weightKg, 2)} ${t("unit.kg")}`} valueNote={<ProvenanceBadge provenance="measured" label={t("wellness.measured")} />} />
                    ))}
                  </List>
                ) : (
                  <div className={styles["stack"]}>
                    <p className={styles["note"]}>{t("wellness.weightOff")}</p>
                    <div className={styles["row"]}>
                      <Link className={buttonClassName("tonal")} to="/intervals/connect">
                        {t("icu.settings")}
                      </Link>
                    </div>
                  </div>
                )}
              </Section>
              {wellness.length > 0 && (
                <Section title={t("wellness.rest")}>
                  <List label={t("wellness.rest")}>
                    {wellness.slice(0, SHOWN).map((d) => {
                      const parts = [
                        intervals(d.restingHeartRate) ? `${t("wellness.rhr")} ${format.number(d.restingHeartRate.value, 0)} ${t("unit.bpm")}` : null,
                        intervals(d.hrv) ? `${t("wellness.hrv")} ${format.number(d.hrv.value, 0)} ${t("unit.ms")}` : null,
                        intervals(d.sleepMinutes) ? `${t("wellness.sleep")} ${format.duration(d.sleepMinutes.value * 60)}` : null,
                      ].filter((p): p is string => p !== null);
                      return <ListItem key={d.id} title={format.day(d.day)} description={parts.join(" · ")} valueNote={<ProvenanceBadge provenance="measured" label={t("wellness.measured")} />} />;
                    })}
                  </List>
                </Section>
              )}
            </div>
          )
        }
      </WithIcuData>
    </>
  );
}
