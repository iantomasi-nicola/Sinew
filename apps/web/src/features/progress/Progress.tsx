import { kcalReference } from "@sinew/data";
import { addDays, type DietReport, type IsoDate } from "@sinew/domain";
import { BarChart, Button, buttonClassName, Callout, Card, Chevron, Disclosure, EmptyState, ErrorState, Facts, GapList, LineChart, List, ListItem, Metric, MetricGrid, PageHeader, ProvenanceBadge, Section, SegmentedControl, Skeleton } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatNumber, formatShortDay, formatSigned, todayIso } from "../checkin/format";
import { CompositionTrend } from "./CompositionTrend";
import { GoalsCard } from "./GoalsCard";
import { useBodyData, type BodyData } from "./data";
import { observedEnergy } from "./energy";
import { BALANCE_DAYS, BALANCE_MIN_DAYS, bodyMassIndex, weeklyBalance, type WeeklyBalance } from "./indicators";
import { PROGRESS_MESSAGES } from "./messages";
import { nutritionSummary, proteinReference } from "./nutrition";
import { weightTrend, WEEKLY_MIN_SAMPLES, type WeightTrend } from "./trend";
import { LifestyleLinks } from "../lifestyle/Links";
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
  if (state.status === "failed") return <ErrorState retry title={t("progress.failed")}>{t("progress.failedBody")}</ErrorState>;
  if (state.status === "loading") return <Skeleton height="12rem" />;
  return <ProgressView runtime={runtime} today={todayIso(runtime.data.ctx.now())} data={state.data} />;
}

interface WaitingRow {
  readonly title: string;
  /** What is missing, in one line or in a few short ones. */
  readonly note: string | readonly string[];
  readonly to: string;
}

function ProgressView({ runtime, today, data }: { readonly runtime: AppRuntime; readonly today: IsoDate; readonly data: BodyData }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const { locale } = useLocale();
  const [range, setRange] = useState<Range>(30);

  const weighIns = useMemo(() => data.weighIns.map((r) => r.weighIn), [data.weighIns]);
  const trend = useMemo(() => weightTrend(weighIns, today, range), [weighIns, today, range]);
  const summary = useMemo(() => nutritionSummary(data.meals, data.foods, data.recipes, today, range), [data, today, range]);
  const observed = useMemo(() => observedEnergy(weighIns, data.meals, data.foods, data.recipes, today), [weighIns, data, today]);
  const week = useMemo(() => nutritionSummary(data.meals, data.foods, data.recipes, today, BALANCE_DAYS), [data, today]);
  const balance = useMemo(() => (week.ok ? weeklyBalance(week.value, observed) : null), [week, observed]);
  // Days declared «I record nothing» are not missing weigh-ins: they leave the denominator, unless a weight exists anyway.
  const skipped = useMemo(() => {
    const withWeight = new Set(weighIns.map((w) => w.day));
    let n = 0;
    for (const day of data.skippedDays) if (day >= addDays(today, -(range - 1)) && day <= today && !withWeight.has(day)) n += 1;
    return n;
  }, [data.skippedDays, weighIns, today, range]);
  // The only kcal target is the limit saved in the Meal Plan's record; Energy only suggests a number for it.
  const target = useMemo(() => (data.targets.status === "ok" ? kcalReference(data.targets.targets) : null), [data.targets]);
  const average = trend.ok ? trend.value.currentAverage : null;
  const bmi = average !== null && data.profile.status === "ok" ? bodyMassIndex(average, data.profile.profile.heightCm) : null;
  // What cannot be shown yet is one quiet list at the end, each row saying what is missing and where to fix it: not a card of its own.
  const waiting: WaitingRow[] = [];
  if (average !== null && bmi === null) waiting.push({ title: t("progress.bmi"), note: t("progress.bmiNeedHeight"), to: "/energy/profile" });
  if (summary.ok && summary.value.loggedDays === 0 && summary.value.unreadableDays === 0) waiting.push({ title: t("progress.nutrition"), note: [t("progress.nutritionEmpty"), t("progress.nutritionEmptyBody")], to: "/meals" });
  if (balance !== null && balance.status !== "ok") {
    waiting.push({
      title: t("progress.balance"),
      note:
        balance.status === "no-tdee"
          ? t("progress.balanceNoTdee")
          : balance.status === "few-days"
            ? fill(t("progress.balanceFew"), { min: BALANCE_MIN_DAYS, count: balance.loggedDays })
            : t("progress.balanceIncomplete"),
      to: "/energy",
    });
  }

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
        {trend.ok && <WeightCard trend={trend.value} skipped={skipped} locale={locale} />}
        <CompositionTrend runtime={runtime} locale={locale} />
        {bmi !== null && <BmiCard bmi={bmi} locale={locale} />}
        {summary.ok ? (
          summary.value.loggedDays > 0 ? (
            <NutritionCard report={summary.value} target={target} protein={proteinReference(average, data.profile.status === "ok" ? data.profile.profile.energyOffsetKcal : undefined)} days={range} locale={locale} />
          ) : (
            summary.value.unreadableDays > 0 && <ErrorState title={t("progress.nutritionBlocked")}>{fill(t("progress.unreadableDays"), { count: summary.value.unreadableDays })}</ErrorState>
          )
        ) : (
          <ErrorState title={t("progress.nutritionBlocked")}>{t("progress.nutritionBlockedBody")}</ErrorState>
        )}
        {balance !== null && balance.status === "ok" && <BalanceCard balance={balance} locale={locale} />}
        <GoalsCard runtime={runtime} goals={data.goals} rows={data.weighIns} today={today} locale={locale} />
      </div>
      <GapList
        title={t("progress.waiting")}
        items={waiting.map((row) => ({
          id: row.to + row.title,
          title: <Link to={row.to}>{row.title}</Link>,
          lines: typeof row.note === "string" ? [row.note] : row.note,
        }))}
      />
      <Section title={t("progress.insights")}>
        <List label={t("progress.insights")}>
          <ListItem title={<Link to="/progress/insights">{t("progress.insightsOpen")}</Link>} description={t("progress.insightsBody")} action={<Chevron />} />
        </List>
      </Section>
      <LifestyleLinks />
      <Section title={t("progress.measures")}>
        <List label={t("progress.measures")}>
          <ListItem title={<Link to="/progress/measures">{t("progress.measuresOpen")}</Link>} description={t("progress.measuresBody")} action={<Chevron />} />
        </List>
      </Section>
      <Section title={t("progress.runTests")}>
        <List label={t("progress.runTests")}>
          <ListItem title={<Link to="/progress/runtests">{t("progress.runTestsOpen")}</Link>} description={t("progress.runTestsBody")} action={<Chevron />} />
        </List>
      </Section>
      <Section title={t("progress.health")}>
        <List label={t("progress.health")}>
          <ListItem title={<Link to="/progress/health">{t("progress.healthOpen")}</Link>} description={t("progress.healthBody")} action={<Chevron />} />
        </List>
      </Section>
      <Section title={t("progress.photos")}>
        <List label={t("progress.photos")}>
          <ListItem title={<Link to="/progress/photos">{t("progress.photosOpen")}</Link>} description={t("progress.photosBody")} action={<Chevron />} />
        </List>
      </Section>
    </>
  );
}

function WeightCard({ trend, skipped, locale }: { readonly trend: WeightTrend; readonly skipped: number; readonly locale: string }) {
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
    <Card className={styles["weight"]}>
      <h2 className={styles["heading"]}>{t("progress.weight")}</h2>
      <div className={styles["weightBody"]}>
      <div className={styles["weightFigures"]}>
      <Metric
        size="display"
        label={t("progress.average")}
        value={trend.currentAverage === null ? null : kg(trend.currentAverage)}
        missing={t("progress.averageNone")}
        {...(trend.currentAverage === null ? {} : { note: <ProvenanceBadge provenance="derived" label={t("progress.provenance.derived")} /> })}
      />
      <Facts
        layout="grid"
        items={[
          {
            label: t("progress.weeklyChange"),
            value: trend.weeklyChangeKg === null ? "—" : `${formatSigned(trend.weeklyChangeKg, locale, 2)} kg`,
            ...(trend.weeklyChangeKg === null ? { note: fill(t("progress.weeklyChangeNone"), { min: WEEKLY_MIN_SAMPLES }) } : {}),
          },
          { label: t("progress.daysWithWeight"), value: fill(t("progress.outOf"), { count: trend.daysWithWeight, days: trend.days - skipped }) },
          ...(skipped > 0 ? [{ label: t("progress.skipped"), value: fill(t("progress.skippedValue"), { count: skipped }) }] : []),
        ]}
      />
      </div>
      <div className={styles["weightChart"]}>
      {trend.daysWithWeight < 2 ? (
        <>
          <Callout flat title={t("progress.chartOne")}>{t("progress.chartOneBody")}</Callout>
          <div>
            <Link to="/checkin" className={buttonClassName("tonal")}>
              {t("progress.toCheckin")}
            </Link>
          </div>
        </>
      ) : (
        <>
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
          tableLabel={t("progress.chart.table")}
          hintLabel={t("progress.chart.hint")}
          formatX={(iso) => formatShortDay(iso as IsoDate, locale)}
          formatY={(v) => formatNumber(v, locale, 1)}
          series={[
            // The first series takes the accent: the moving average is the figure, the raw weigh-ins are the neutral points behind it.
            { id: "average", label: t("progress.series.average"), points: trend.average.map((p) => ({ x: p.day, y: p.average })) },
            { id: "weight", label: t("progress.series.weight"), connectGaps: true, points: trend.daily.map((p) => ({ x: p.day, y: p.weightKg })) },
          ]}
        />
      ) : (
        <BarChart
          label={fill(t("progress.chart.weekly"), { weeks: trend.weeks.length })}
          headers={{ category: t("progress.chart.weekEnding"), value: t("progress.chart.change") }}
          missingLabel={t("progress.chart.missing")}
          emptyLabel={t("progress.chart.empty")}
          loadingLabel={t("progress.chart.loading")}
          tableLabel={t("progress.chart.table")}
          hintLabel={t("progress.chart.hint")}
          formatValue={(v) => formatSigned(v, locale, 2)}
          bars={trend.weeks.map((w) => ({ label: formatShortDay(w.end, locale), value: w.changeKg }))}
        />
      )}
        </>
      )}
      </div>
      </div>
      <div className={styles["weightHow"]}>
        <Disclosure flush title={t("progress.how")}>
          <p className={styles["small"]}>{t("progress.howMean")}</p>
          <p className={styles["small"]}>{fill(t("progress.howWeek"), { min: WEEKLY_MIN_SAMPLES })}</p>
        </Disclosure>
      </div>
    </Card>
  );
}

function NutritionCard({ report, target, protein, days, locale }: { readonly report: DietReport; readonly target: number | null; readonly protein: ReturnType<typeof proteinReference>; readonly days: number; readonly locale: string }) {
  const t = useCatalog(PROGRESS_MESSAGES);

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
              target !== null ? (
                fill(t("progress.targetValue"), { kcal: formatNumber(target, locale, 0) })
              ) : (
                <Link to="/meals?view=day&sheet=targets" className={styles["link"]}>
                  {t("progress.toEnergy")}
                </Link>
              ),
          },
          ...(protein === null
            ? []
            : [{ label: t("progress.proteinRef"), value: fill(t("progress.proteinRefValue"), { low: formatNumber(protein.low, locale, 0), high: formatNumber(protein.high, locale, 0), mid: formatNumber(protein.perDay, locale, 0) }) }]),
          ...(target !== null && kcal !== null
            ? [{ label: t("progress.targetDiffer"), value: fill(t("progress.targetDifferValue"), { value: formatSigned(kcal - target, locale, 0) }) }]
            : []),
        ]}
      />
      {report.unreadableDays > 0 && <p className={styles["small"]}>{fill(t("progress.unreadableDays"), { count: report.unreadableDays })}</p>}
      {!report.averages.kcal.reliable && <p className={styles["small"]}>{t("progress.incompleteBody")}</p>}
      <BarChart
        label={fill(t("progress.chart.intake"), { days })}
        headers={{ category: t("progress.chart.day"), value: t("progress.chart.intakeValue") }}
        missingLabel={t("progress.chart.missing")}
        emptyLabel={t("progress.chart.empty")}
        loadingLabel={t("progress.chart.loading")}
        tableLabel={t("progress.chart.table")}
        hintLabel={t("progress.chart.hint")}
        formatValue={(v) => formatNumber(v, locale, 0)}
        bars={report.days.map((d) => ({ label: formatShortDay(d.day, locale), value: d.totals === null ? null : d.totals.nutrients.kcal.total }))}
      />
    </Card>
  );
}

function BmiCard({ bmi, locale }: { readonly bmi: number; readonly locale: string }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  return (
    <Card>
      <h2 className={styles["heading"]}>{t("progress.bmi")}</h2>
      <Metric
        size="display"
        value={fill(t("progress.bmiValue"), { value: formatNumber(bmi, locale, 1) })}
        note={
          <>
            <ProvenanceBadge provenance="derived" label={t("progress.provenance.derived")} /> {t("progress.bmiBasis")}
          </>
        }
      />
      <p className={styles["small"]}>{t("progress.bmiLimits")}</p>
    </Card>
  );
}

function BalanceCard({ balance, locale }: { readonly balance: Extract<WeeklyBalance, { readonly status: "ok" }>; readonly locale: string }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  return (
    <Card>
      <h2 className={styles["heading"]}>{t("progress.balance")}</h2>
      <Metric
        size="display"
        label={t("progress.balancePerDay")}
        value={fill(t("progress.balanceKcal"), { value: formatSigned(balance.kcalPerDay, locale, 0) })}
        note={
          <>
            <ProvenanceBadge provenance="derived" label={t("progress.provenance.derived")} /> {t("progress.balanceNote")}
          </>
        }
      />
      <Facts
        items={[
          { label: t("progress.balanceTotal"), value: fill(t("progress.balanceKcal"), { value: formatSigned(balance.totalKcal, locale, 0) }) },
          {
            label: t("progress.balanceKg"),
            value: fill(t("progress.balanceKgValue"), {
              value: formatSigned(balance.equivalentKg.value, locale, 2),
              low: formatSigned(balance.equivalentKg.low, locale, 2),
              high: formatSigned(balance.equivalentKg.high, locale, 2),
            }),
          },
          { label: t("progress.balanceNeed"), value: fill(t("progress.balanceKcal"), { value: formatNumber(balance.tdeeKcal, locale, 0) }) },
          { label: t("progress.balanceDays"), value: fill(t("progress.outOf"), { count: balance.loggedDays, days: BALANCE_DAYS }) },
        ]}
      />
      <p className={styles["small"]}>{t("progress.balanceKgNote")}</p>
    </Card>
  );
}
