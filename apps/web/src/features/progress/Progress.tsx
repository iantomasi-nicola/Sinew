import type { DietReport, IsoDate } from "@sinew/domain";
import { BarChart, Button, Card, Disclosure, EmptyState, ErrorState, Facts, LineChart, Metric, MetricGrid, PageHeader, ProvenanceBadge, SegmentedControl, Skeleton } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatNumber, formatShortDay, formatSigned, todayIso } from "../checkin/format";
import { useBodyData, type BodyData } from "./data";
import { energyTarget, observedEnergy } from "./energy";
import { PROGRESS_MESSAGES } from "./messages";
import { nutritionSummary } from "./nutrition";
import { weightTrend, WEEKLY_MIN_SAMPLES, type WeightTrend } from "./trend";
import styles from "./Progress.module.css";

const RANGES = [7, 30, 90] as const;
type Range = (typeof RANGES)[number];
type View = "daily" | "weekly";

/** Progress: how the weight moves, and what was actually eaten, over the last 7, 30 or 90 days. */
export function Progress() {
  const t = useCatalog(PROGRESS_MESSAGES);
  return (
    <>
      <PageHeader title={t("progress.title")} subtitle={t("progress.lead")} />
      <WithRuntime>{(runtime) => <ProgressData runtime={runtime} />}</WithRuntime>
    </>
  );
}

function ProgressData({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const state = useBodyData(runtime);
  if (state.status === "failed") return <ErrorState title={t("progress.failed")}>{t("progress.failedBody")}</ErrorState>;
  if (state.status === "loading") return <Skeleton height="12rem" />;
  return <ProgressView today={todayIso(runtime.data.ctx.now())} data={state.data} />;
}

function ProgressView({ today, data }: { readonly today: IsoDate; readonly data: BodyData }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const { locale } = useLocale();
  const [range, setRange] = useState<Range>(30);

  const weighIns = useMemo(() => data.weighIns.map((r) => r.weighIn), [data.weighIns]);
  const trend = useMemo(() => weightTrend(weighIns, today, range), [weighIns, today, range]);
  const summary = useMemo(() => nutritionSummary(data.meals, data.foods, data.recipes, today, range), [data, today, range]);
  const target = useMemo(
    () => energyTarget(observedEnergy(weighIns, data.meals, data.foods, data.recipes, today), data.profile.status === "ok" ? data.profile.profile : null),
    [weighIns, data, today],
  );

  return (
    <>
      <SegmentedControl
        label={t("progress.range")}
        value={String(range)}
        options={RANGES.map((r) => ({ value: String(r), label: t(`progress.range.${r}`) }))}
        onChange={(value) => setRange(RANGES.find((r) => String(r) === value) ?? 30)}
      />
      {data.rejected > 0 && <p className={styles["small"]}>{fill(t("progress.rejected"), { count: data.rejected })}</p>}
      <div className={styles["cards"]}>
        {trend.ok && <WeightCard trend={trend.value} locale={locale} />}
        {summary.ok ? (
          <NutritionCard report={summary.value} target={target} days={range} locale={locale} />
        ) : (
          <ErrorState title={t("progress.nutritionBlocked")}>{t("progress.nutritionBlockedBody")}</ErrorState>
        )}
      </div>
    </>
  );
}

function WeightCard({ trend, locale }: { readonly trend: WeightTrend; readonly locale: string }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const navigate = useNavigate();
  const [view, setView] = useState<View>("daily");
  const kg = (value: number): string => fill(t("progress.kg"), { value: formatNumber(value, locale, 2) });

  if (trend.daysWithWeight === 0) {
    return (
      <EmptyState
        title={t("progress.weightEmpty")}
        action={
          <Button variant="tonal" onClick={() => void navigate("/checkin")}>
            {t("progress.toCheckin")}
          </Button>
        }
      >
        {t("progress.weightEmptyBody")}
      </EmptyState>
    );
  }

  return (
    <Card>
      <h2 className={styles["heading"]}>{t("progress.weight")}</h2>
      <Metric
        size="display"
        label={t("progress.average")}
        value={trend.currentAverage === null ? null : kg(trend.currentAverage)}
        missing={t("progress.averageNone")}
        {...(trend.currentAverage === null ? {} : { note: <ProvenanceBadge provenance="derived" label={t("progress.provenance.derived")} /> })}
      />
      <Facts
        items={[
          {
            label: t("progress.weeklyChange"),
            value: trend.weeklyChangeKg === null ? fill(t("progress.weeklyChangeNone"), { min: WEEKLY_MIN_SAMPLES }) : `${formatSigned(trend.weeklyChangeKg, locale, 2)} kg`,
          },
          { label: t("progress.daysWithWeight"), value: fill(t("progress.outOf"), { count: trend.daysWithWeight, days: trend.days }) },
        ]}
      />
      <SegmentedControl
        label={t("progress.view")}
        value={view}
        options={[
          { value: "daily", label: t("progress.view.daily") },
          { value: "weekly", label: t("progress.view.weekly") },
        ]}
        onChange={setView}
      />
      {view === "daily" ? (
        <LineChart
          label={fill(t("progress.chart.daily"), { days: trend.days })}
          xHeader={t("progress.chart.day")}
          missingLabel={t("progress.chart.missing")}
          emptyLabel={t("progress.chart.empty")}
          loadingLabel={t("progress.chart.loading")}
          formatX={(iso) => formatShortDay(iso as IsoDate, locale)}
          formatY={(v) => formatNumber(v, locale, 1)}
          series={[
            { id: "weight", label: t("progress.series.weight"), connectGaps: true, points: trend.daily.map((p) => ({ x: p.day, y: p.weightKg })) },
            { id: "average", label: t("progress.series.average"), points: trend.average.map((p) => ({ x: p.day, y: p.average })) },
          ]}
        />
      ) : (
        <BarChart
          label={fill(t("progress.chart.weekly"), { weeks: trend.weeks.length })}
          headers={{ category: t("progress.chart.weekEnding"), value: t("progress.chart.change") }}
          missingLabel={t("progress.chart.missing")}
          emptyLabel={t("progress.chart.empty")}
          loadingLabel={t("progress.chart.loading")}
          formatValue={(v) => formatSigned(v, locale, 2)}
          bars={trend.weeks.map((w) => ({ label: formatShortDay(w.end, locale), value: w.changeKg }))}
        />
      )}
      <Disclosure title={t("progress.how")}>
        <p className={styles["small"]}>{t("progress.howMean")}</p>
        <p className={styles["small"]}>{fill(t("progress.howWeek"), { min: WEEKLY_MIN_SAMPLES })}</p>
      </Disclosure>
    </Card>
  );
}

function NutritionCard({ report, target, days, locale }: { readonly report: DietReport; readonly target: ReturnType<typeof energyTarget>; readonly days: number; readonly locale: string }) {
  const t = useCatalog(PROGRESS_MESSAGES);

  if (report.loggedDays === 0) return <EmptyState title={t("progress.nutritionEmpty")}>{t("progress.nutritionEmptyBody")}</EmptyState>;

  const average = (key: "kcal" | "protein" | "carbs" | "fat", unit: "kcalDay" | "gramsDay"): string => {
    const a = report.averages[key];
    if (a.perDay === null) return t("progress.chart.missing");
    const text = fill(t(`progress.${unit}`), { value: formatNumber(a.perDay, locale, 0) });
    return a.reliable ? text : `${text} · ${t("progress.incomplete")}`;
  };
  const kcal = report.averages.kcal.perDay;

  return (
    <Card>
      <h2 className={styles["heading"]}>{t("progress.nutrition")}</h2>
      <Facts items={[{ label: t("progress.loggedDays"), value: fill(t("progress.outOf"), { count: report.loggedDays, days }) }]} />
      <MetricGrid>
        <Metric label={t("progress.energyPerDay")} value={average("kcal", "kcalDay")} />
        <Metric label={t("progress.protein")} value={average("protein", "gramsDay")} />
        <Metric label={t("progress.carbs")} value={average("carbs", "gramsDay")} />
        <Metric label={t("progress.fat")} value={average("fat", "gramsDay")} />
      </MetricGrid>
      <Facts
        items={[
          {
            label: t("progress.target"),
            value:
              target.status === "ok" ? (
                fill(t("progress.targetValue"), { kcal: formatNumber(target.kcalPerDay, locale, 0) })
              ) : (
                <Link to="/energy" className={styles["link"]}>
                  {t("progress.toEnergy")}
                </Link>
              ),
          },
          ...(target.status === "ok" && kcal !== null
            ? [{ label: t("progress.targetDiffer"), value: fill(t("progress.targetDifferValue"), { value: formatSigned(kcal - target.kcalPerDay, locale, 0) }) }]
            : []),
        ]}
      />
      {!report.averages.kcal.reliable && <p className={styles["small"]}>{t("progress.incompleteBody")}</p>}
      <BarChart
        label={fill(t("progress.chart.intake"), { days })}
        headers={{ category: t("progress.chart.day"), value: t("progress.chart.intakeValue") }}
        missingLabel={t("progress.chart.missing")}
        emptyLabel={t("progress.chart.empty")}
        loadingLabel={t("progress.chart.loading")}
        formatValue={(v) => formatNumber(v, locale, 0)}
        bars={report.days.map((d) => ({ label: formatShortDay(d.day, locale), value: d.totals === null ? null : d.totals.nutrients.kcal.total }))}
      />
    </Card>
  );
}
