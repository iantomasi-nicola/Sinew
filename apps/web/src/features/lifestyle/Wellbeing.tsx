import { addDays, comparePeriods, type DailyWellness, type WellnessField } from "@sinew/domain";
import { BarChart, Button, buttonClassName, Card, DayStrip, ErrorState, PageHeader, SegmentedControl, Skeleton, Snackbar } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatNumber, formatShortDay, formatSigned } from "../checkin/format";
import { useMealFormat } from "../mealplan/format";
import { MEALPLAN_CORE } from "../mealplan/messages-core";
import { setFeeling } from "./actions";
import { useWellnessDays } from "./data";
import styles from "./Lifestyle.module.css";
import { LIFESTYLE_MESSAGES, type LifestyleKey } from "./messages";
import { LifestyleTabs } from "./Tabs";
import { useDay } from "./useDay";

/** The four feelings of this screen. Productivity exists in the record but is not asked here. */
const FEELINGS = ["mood", "energy", "stress", "sleepQuality"] as const satisfies readonly WellnessField[];
type Feeling = (typeof FEELINGS)[number];
const STEPS = ["1", "2", "3", "4", "5"] as const;
type Period = "7" | "30";

/** `/progress/wellbeing` — mood, energy, stress and perceived sleep: one tap each, for any day, with plain averages and coverage. */
export function Wellbeing() {
  return <WithRuntime>{(runtime) => <Screen runtime={runtime} />}</WithRuntime>;
}

interface Notice {
  readonly text: string;
  readonly error?: boolean;
  readonly undo?: () => Promise<void>;
}

const valueOf = (entry: DailyWellness | undefined, field: Feeling): number | undefined => entry?.[field]?.value;

function Screen({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(LIFESTYLE_MESSAGES);
  const { locale } = useLocale();
  const { dayStrip } = useMealFormat(MEALPLAN_CORE);
  const { today, day, setDay } = useDay(runtime);
  const state = useWellnessDays(runtime);
  const [period, setPeriod] = useState<Period>("7");
  const [chartField, setChartField] = useState<Feeling>("mood");
  const [notice, setNotice] = useState<Notice | null>(null);
  const ctx = runtime.data.ctx;

  const days = state.status === "ready" ? state.days : null;
  const entry = days?.get(day);
  const yesterday = days?.get(addDays(day, -1));
  const canCopy = entry === undefined || FEELINGS.every((f) => valueOf(entry, f) === undefined) ? FEELINGS.some((f) => valueOf(yesterday, f) !== undefined) : false;
  const name = (f: Feeling): string => t(`wb.${f}`);

  const entries = useMemo(() => (days === null ? [] : [...days.values()]), [days]);
  const length = Number(period);
  const compare = useMemo(() => Object.fromEntries(FEELINGS.map((f) => [f, comparePeriods(entries, f, today, length)])) as Record<Feeling, ReturnType<typeof comparePeriods>>, [entries, today, length]);
  const bars = useMemo(() => {
    const out: { label: string; value: number | null }[] = [];
    for (let i = length - 1; i >= 0; i -= 1) {
      const d = addDays(today, -i);
      out.push({ label: formatShortDay(d, locale), value: valueOf(days?.get(d), chartField) ?? null });
    }
    return out;
  }, [days, today, length, chartField, locale]);

  const failed = (): void => setNotice({ text: t("ls.failedWrite"), error: true });

  const set = async (field: Feeling, value: number | null, before: number | undefined): Promise<void> => {
    const done = await setFeeling(ctx, day, field, value);
    if (!done.ok) return failed();
    setNotice({
      text: value === null ? fill(t("wb.cleared"), { field: name(field) }) : fill(t("wb.noted"), { field: name(field), value }),
      undo: async () => {
        const back = await setFeeling(ctx, day, field, before ?? null);
        if (back.ok) setNotice({ text: t("ls.undone") });
        else failed();
      },
    });
  };

  const copyYesterday = async (): Promise<void> => {
    const before = FEELINGS.map((f) => [f, valueOf(entry, f)] as const);
    for (const f of FEELINGS) {
      const v = valueOf(yesterday, f);
      if (v === undefined) continue;
      const done = await setFeeling(ctx, day, f, v);
      if (!done.ok) return failed();
    }
    setNotice({
      text: t("wb.copied"),
      undo: async () => {
        for (const [f, v] of before) await setFeeling(ctx, day, f, v ?? null);
        setNotice({ text: t("ls.undone") });
      },
    });
  };

  if (state.status === "failed") return <ErrorState retry title={t("ls.failed")}>{t("ls.failedBody")}</ErrorState>;
  if (state.status === "loading") return <Skeleton height="12rem" />;

  const mean = (m: number | null): string => (m === null ? t("wb.meanNone") : formatNumber(m, locale, 1, 1));
  const anyData = FEELINGS.some((f) => compare[f].current.recordedDays > 0 || compare[f].previous.recordedDays > 0);

  return (
    <>
      <PageHeader back={<BackLink to="/progress">{t("ls.back")}</BackLink>} title={t("wb.title")} subtitle={t("wb.lead")} />
      <LifestyleTabs t={t} />
      <div className={styles["layout"]}>
        <div className={styles["column"]}>
          <DayStrip label={t("ls.day")} anchor={day} value={day} onChange={setDay} format={dayStrip} max={today} />
          <Card>
            <div className={styles["form"]}>
              {FEELINGS.map((f) => {
                const current = valueOf(entry, f);
                const low = t(`wb.low.${f}` as LifestyleKey);
                const high = t(`wb.high.${f}` as LifestyleKey);
                return (
                  <div key={f} className={styles["feeling"]}>
                    <div className={styles["feelingHead"]}>
                      <p className={styles["feelingName"]}>{name(f)}</p>
                      {current === undefined ? (
                        <span className={styles["hint"]}>{t("wb.notRecorded")}</span>
                      ) : (
                        <Button variant="text" aria-label={fill(t("wb.clear"), { field: name(f) })} onClick={() => void set(f, null, current)}>
                          {t("ls.undo")}
                        </Button>
                      )}
                    </div>
                    <div className={styles["steps"]}>
                      <SegmentedControl
                        label={name(f)}
                        layout="fill"
                        value={current === undefined ? null : (String(current) as (typeof STEPS)[number])}
                        options={STEPS.map((s) => ({ value: s, label: s }))}
                        onChange={(s) => void set(f, Number(s), current)}
                      />
                    </div>
                    <div className={styles["ends"]} aria-hidden="true">
                      <span>1 · {low}</span>
                      <span>5 · {high}</span>
                    </div>
                  </div>
                );
              })}
              <p className={styles["note"]}>{t("wb.measuredNote")}</p>
              <div className={styles["actions"]}>
                {canCopy && (
                  <Button variant="tonal" onClick={() => void copyYesterday()}>
                    {t("wb.sameAsYesterday")}
                  </Button>
                )}
                <Link to="/checkin" className={buttonClassName("text")}>
                  {t("wb.checkinLink")}
                </Link>
              </div>
            </div>
          </Card>
        </div>
        <div className={styles["column"]}>
          <SegmentedControl label={t("wb.period")} value={period} options={[{ value: "7", label: t("wb.period.7") }, { value: "30", label: t("wb.period.30") }]} onChange={setPeriod} />
          {!anyData ? (
            <p className={styles["note"]}>{t("wb.trendEmpty")}</p>
          ) : (
            <Card>
              <div className={styles["form"]}>
                {FEELINGS.map((f) => {
                  const c = compare[f];
                  return (
                    <div key={f} className={styles["trendRow"]}>
                      <div>
                        <p className={styles["feelingName"]}>{name(f)}</p>
                        <p className={styles["hint"]}>
                          {fill(t("wb.coverage"), { recorded: c.current.recordedDays, days: c.current.days })} · {c.previous.mean === null ? t("wb.previousNone") : fill(t("wb.previous"), { mean: mean(c.previous.mean) })}
                        </p>
                      </div>
                      <div className={styles["trendFigure"]}>
                        <span className={styles["figure"]}>{c.current.mean === null ? "–" : mean(c.current.mean)}</span>
                        {c.difference !== null && <p className={styles["hint"]}>{fill(t("wb.diff"), { diff: formatSigned(c.difference, locale, 1) })}</p>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
          {anyData && (
            <>
              <SegmentedControl label={t("wb.trend")} layout="fill" value={chartField} options={FEELINGS.map((f) => ({ value: f, label: t(`wb.short.${f}` as LifestyleKey) }))} onChange={setChartField} />
              <BarChart
                status="ready"
                bars={bars}
                label={fill(t("wb.chart.label"), { field: name(chartField), days: length })}
                headers={{ category: t("wb.chart.day"), value: t("wb.chart.value") }}
                missingLabel={t("wb.chart.missing")}
                loadingLabel={t("wb.chart.loading")}
                tableLabel={t("wb.chart.table")}
                hintLabel={t("wb.chart.hint")}
                emptyLabel={t("wb.chart.empty")}
              />
            </>
          )}
          {state.unreadable > 0 && <p className={styles["note"]}>{fill(t("ls.unreadable"), { count: state.unreadable })}</p>}
        </div>
      </div>
      {notice !== null && (
        <Snackbar
          {...(notice.error === true ? { error: true } : {})}
          {...(notice.undo === undefined ? {} : { action: <Button variant="text" onClick={() => void notice.undo?.()}>{t("ls.undo")}</Button> })}
        >
          {notice.text}
        </Snackbar>
      )}
    </>
  );
}
