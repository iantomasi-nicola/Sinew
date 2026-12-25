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
  const partial = previous.filter((w) => w.load !== null && w.missing > 0);
  return (
    <Section title={t("tl.title")}>
      <MetricGrid label={t("tl.title")}>
        <Metric
          label={t("tl.now")}
          value={week.load === null ? null : au(week.load.value)}
          unit={t("tl.unit")}
          note={week.load === null ? t("tl.noEffort") : <ProvenanceBadge provenance={week.load.provenance} label={t("p.estimated")} />}
        />
        <Metric
          label={t("tl.before")}
          value={previousMean === null ? null : au(previousMean.load.value)}
          unit={t("tl.unit")}
          note={tf("tl.complete", { weeks: String(previousMean?.weeks ?? 0), all: String(LOAD_PREVIOUS_WEEKS) })}
        />
      </MetricGrid>
      {week.load !== null && week.missing > 0 && <p className={shared["note"]}>{tf("tl.partial", { counted: String(week.counted), all: String(week.counted + week.missing) })}</p>}
      <Disclosure title={t("tl.weeks")}>
        <div className={shared["stack"]}>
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
          {partial.length > 0 && <p className={shared["note"]}>{tf("tl.partialWeeks", { weeks: partial.map((w) => fmt.day(w.monday)).join(", ") })}</p>}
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
