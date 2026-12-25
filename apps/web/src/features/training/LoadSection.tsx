import type { IsoDate } from "@sinew/domain";
import { LOAD_PREVIOUS_WEEKS, weeklyLoad, type LoadSession } from "@sinew/science";
import { BarChart, Disclosure, Metric, MetricGrid, ProvenanceBadge, Section } from "@sinew/ui";
import { useMemo } from "react";
import type { TrainingFormat } from "./format";
import { TRAINING_LOAD_SWITCHES } from "./load";
import shared from "./Training.module.css";

/**
 * The load of the week next to the four before it (SCI-TR-07). It describes and stops there: no ratio, no threshold, no colour that judges,
 * no word about injuries. A week with a session that has no effort says it is partial and stays out of the mean.
 */
export function LoadSection({ sessions, today, format }: { readonly sessions: readonly LoadSession[]; readonly today: IsoDate; readonly format: TrainingFormat }) {
  const { t, tf, fmt } = format;
  const result = useMemo(() => weeklyLoad(sessions, today, { enabled: TRAINING_LOAD_SWITCHES["SCI-TR-07"] }), [sessions, today]);
  if (result.status !== "ok") return null;
  const { week, previous, previousMean } = result.value;
  const weeks = [...previous, week];
  if (weeks.every((w) => w.counted + w.missing === 0)) return null;
  if (weeks.every((w) => w.load === null)) {
    return (
      <Section title={t("tl.title")}>
        <p className={shared["note"]}>{t("tl.start")}</p>
      </Section>
    );
  }
  const au = (value: number): string => fmt.number(value, 0);
  const ratio = (part: number, all: number): string => tf("tl.ratio", { part: String(part), all: String(all) });
  const badge = <ProvenanceBadge provenance="estimated" label={t("p.estimated")} />;
  const partial = previous.filter((w) => w.missing > 0);
  return (
    <Section title={t("tl.title")}>
      <MetricGrid label={t("tl.title")}>
        <Metric label={t("tl.now")} value={week.load === null ? null : au(week.load.value)} unit={t("tl.unit")} {...(week.load === null ? {} : { note: badge })} />
        <Metric label={t("tl.sessions")} value={ratio(week.counted, week.counted + week.missing)} />
        <Metric label={t("tl.before")} value={previousMean === null ? null : au(previousMean.load.value)} unit={t("tl.unit")} {...(previousMean === null ? {} : { note: badge })} />
        <Metric label={t("tl.counted")} value={ratio(previousMean?.weeks ?? 0, LOAD_PREVIOUS_WEEKS)} />
      </MetricGrid>
      {(week.missing > 0 || partial.length > 0) && <p className={shared["note"]}>{t("tl.only")}</p>}
      <Disclosure title={t("tl.weeks")}>
        <div className={shared["stack"]}>
          <p className={shared["note"]}>{partial.length === 0 ? t("tl.running") : tf("tl.partialWeeks", { weeks: partial.map((w) => fmt.day(w.monday)).join(", ") })}</p>
          <BarChart
            status="ready"
            bars={weeks.map((w) => ({ label: fmt.day(w.monday), value: w.load?.value ?? null }))}
            label={t("tl.chart")}
            headers={{ category: t("tl.chartWeek"), value: tf("tl.chartValue", { unit: t("tl.unit") }) }}
            missingLabel={t("tl.chartMissing")}
            loadingLabel={t("tl.chart")}
            emptyLabel={t("tl.chartMissing")}
            tableLabel={t("tl.table")}
            hintLabel={t("tl.hint")}
            formatValue={au}
          />
        </div>
      </Disclosure>
      <Disclosure title={t("tl.how")}>
        <div className={shared["stack"]}>
          <p className={shared["note"]}>{t("tl.how1")}</p>
          <p className={shared["note"]}>{t("tl.how2")}</p>
          <p className={shared["note"]}>{t("tl.how3")}</p>
          <p className={shared["note"]}>{t("tl.source")}</p>
        </div>
      </Disclosure>
    </Section>
  );
}
