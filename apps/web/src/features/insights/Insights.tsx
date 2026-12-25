import { addDays, type IsoDate } from "@sinew/domain";
import { buttonClassName, Callout, ErrorState, Field, GapList, List, PageHeader, Section, SegmentedControl, Skeleton, type GapListItem } from "@sinew/ui";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { formatShortDay, todayIso } from "../checkin/format";
import { useSoreness, useWellnessDays } from "../lifestyle/data";
import { useBodyData } from "../progress/data";
import { buildLog } from "../training/log";
import { BodyArea, FeelingsArea, FoodArea, RestArea, TimeRow, TrainingArea, windowText } from "./Areas";
import { useInsightsFormat, type InsightsFormat } from "./format";
import styles from "./Insights.module.css";
import { measureValues, PERIODS, sorenessInsight, trainingInsight, type Measure } from "./model";
import { MAX_CUSTOM_DAYS, parsePeriod, periodQuery, rangeProblem, type PeriodChoice } from "./period";
import { hasData, MeasureRow, type AreaProps } from "./parts";

const CUSTOM = "custom";
const AREAS = ["body", "food", "training", "rest", "feelings"] as const;
type Area = (typeof AREAS)[number];

/** The summary on a desktop: two columns, so a short area leaves no hole beside a long one. In a single column the order is the same. */
const COLUMNS: readonly (readonly Area[])[] = [["body", "food", "training"], ["rest", "feelings"]];

/** The few measures each area shows on the summary; the rest is one tap away. */
const HEADLINES: Readonly<Record<Exclude<Area, "training">, readonly Measure[]>> = {
  body: ["weight"],
  food: ["kcal", "protein"],
  rest: ["sleep", "restingHeartRate"],
  feelings: ["mood", "energy"],
};

/** `/progress/insights` — every area in short; `?area=` opens one with its charts. `?days=` and `?measure=` keep the choices in the address. */
export function Insights() {
  return <WithRuntime>{(runtime) => <Screen runtime={runtime} />}</WithRuntime>;
}

function Screen({ runtime }: { readonly runtime: AppRuntime }) {
  const f = useInsightsFormat();
  const { t, tf } = f;
  const [params, setParams] = useSearchParams();
  const area = AREAS.find((a) => a === params.get("area")) ?? null;
  const body = useBodyData(runtime);
  const wellness = useWellnessDays(runtime);
  const soreness = useSoreness(runtime);
  const today = todayIso(runtime.data.ctx.now());
  const yesterday = addDays(today, -1);
  const { choice, rejected } = parsePeriod(params, yesterday);
  const { days, to } = choice;

  const data = body.status === "ready" ? body.data : null;
  const feelings = wellness.status === "ready" ? wellness.days : null;
  const values = useMemo(() => (data === null || feelings === null ? null : measureValues(data, feelings, to, days)), [data, feelings, to, days]);
  const entries = useMemo(() => (data === null ? [] : buildLog(data.sessions, data.activities).entries), [data]);
  const training = useMemo(() => trainingInsight(entries, to, days), [entries, to, days]);

  const set = (key: string, value: string): void => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next, { replace: true });
  };
  /** A preset keeps `?days=`; dates chosen by hand take `?from=&to=` instead and the two never mix. */
  const choosePeriod = (value: string): void => {
    const next = new URLSearchParams(params);
    next.delete("days");
    next.delete("from");
    next.delete("to");
    if (value === CUSTOM) {
      next.set("from", choice.from);
      next.set("to", choice.to);
    } else next.set("days", value);
    setParams(next, { replace: true });
  };
  const setPeriod = (from: string, end: string): void => {
    const next = new URLSearchParams(params);
    next.delete("days");
    next.set("from", from);
    next.set("to", end);
    setParams(next, { replace: true });
  };
  const query = periodQuery(choice);
  const header = area === null ? <PageHeader back={<BackLink to="/progress">{t("in.back")}</BackLink>} title={t("in.title")} subtitle={t("in.lead")} /> : <PageHeader back={<BackLink to={`/progress/insights?${query}`}>{t("in.backInsights")}</BackLink>} title={t(`in.area.${area}`)} />;

  if (body.status === "failed" || wellness.status === "failed" || soreness.status === "failed")
    return (
      <>
        {header}
        <ErrorState retry title={t("in.failed")}>{t("in.failedBody")}</ErrorState>
      </>
    );
  if (data === null || feelings === null || soreness.status !== "ready" || wellness.status !== "ready")
    return (
      <>
        {header}
        <Skeleton height="12rem" />
      </>
    );
  if (values === null)
    return (
      <>
        {header}
        <ErrorState title={t("in.diary")}>{t("in.diaryBody")}</ErrorState>
      </>
    );

  const name = choice.preset === null ? `${formatShortDay(choice.from, f.locale)} – ${formatShortDay(choice.to, f.locale)}` : t(`in.period.${choice.preset}`);
  const props: AreaProps = { f, values, to, days, name };
  const sore = [...soreness.days.values()];
  const unreadable = data.rejected + wellness.unreadable + soreness.unreadable;
  const screen = { area: props, chosen: params.get("measure"), onChoose: (m: Measure) => set("measure", m) };
  const gaps = gapsOf(props, training !== null, sorenessInsight(sore, to, days) !== null).filter((g) => area === null || g.area === area);

  const content = (): ReactNode => {
    switch (area) {
      case "body":
        return <BodyArea {...screen} />;
      case "food":
        return <FoodArea {...screen} data={data} />;
      case "training":
        return <TrainingArea area={props} insight={training} data={data} endMs={endOfDay(addDays(to, 1))} />;
      case "rest":
        return <RestArea {...screen} />;
      case "feelings":
        return <FeelingsArea {...screen} soreness={sore} />;
      case null:
        return (
          <div className={styles["layout"]}>
            {COLUMNS.map((column) => (
              <div key={column[0]} className={styles["column"]}>
                {column.map((a) => {
                  const measures = a === "training" ? [] : HEADLINES[a].filter((m) => hasData(m, props));
                  if (a === "training" ? training === null : measures.length === 0) return null;
                  const name = t(`in.area.${a}`);
                  return (
                    <Section
                      key={a}
                      title={name}
                      action={
                        <Link to={`/progress/insights?area=${a}&${query}`} className={buttonClassName("text")} aria-label={tf("in.detailsOf", { area: name })}>
                          {t("in.details")}
                        </Link>
                      }
                    >
                      <List label={name}>
                        {training !== null && a === "training" && <TimeRow area={props} title={t("in.t.time")} now={training.current} before={training.previous} />}
                        {measures.map((m) => (
                          <MeasureRow key={m} measure={m} area={props} />
                        ))}
                      </List>
                    </Section>
                  );
                })}
              </div>
            ))}
          </div>
        );
    }
  };

  return (
    <>
      {header}
      <SegmentedControl label={t("in.period")} value={choice.preset === null ? CUSTOM : String(choice.preset)} options={[...PERIODS.map((p) => ({ value: String(p), label: t(`in.period.${p}`) })), { value: CUSTOM, label: t("in.period.custom") }]} onChange={choosePeriod} />
      {choice.preset === null && <RangePicker choice={choice} yesterday={yesterday} f={f} onChange={setPeriod} />}
      {rejected && <Callout title={t("in.rangeRejected")}>{tf("in.rangeRejectedBody", { max: MAX_CUSTOM_DAYS })}</Callout>}
      <p className={styles["note"]}>{windowText(props)}</p>
      {unreadable > 0 && <p className={styles["note"]}>{tf("in.unreadable", { count: unreadable })}</p>}
      {content()}
      <GapList title={t("in.gaps")} items={gaps} />
    </>
  );
}

/** The last instant before today, in the person's own time zone. */
function endOfDay(today: IsoDate): number {
  return new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10))).getTime() - 1;
}

/** What has no record in the two periods, and where it is filled. */
function gapsOf(props: AreaProps, trained: boolean, sore: boolean): readonly (GapListItem & { readonly area: Area })[] {
  const { t } = props.f;
  const none = (...measures: Measure[]): boolean => measures.every((m) => !hasData(m, props));
  const gap = (area: Area, id: string, missing: boolean, title: string, line: string, to: string) => (missing ? [{ area, id, title: <Link to={to}>{title}</Link>, lines: [line] }] : []);
  return [
    ...gap("body", "weight", none("weight"), t("in.m.weight"), t("in.gap.weight"), "/checkin"),
    ...gap("body", "bodyFat", none("bodyFat"), t("in.m.bodyFat"), t("in.gap.bodyFat"), "/checkin"),
    ...gap("food", "diary", none("kcal", "protein", "carbs", "fat"), t("in.gap.diary"), t("in.gap.diaryBody"), "/meals"),
    ...gap("food", "water", none("water"), t("in.m.water"), t("in.gap.water"), "/checkin"),
    ...gap("training", "training", !trained, t("in.area.training"), t("in.gap.trainingBody"), "/training/log"),
    ...gap("rest", "sleep", none("sleep"), t("in.m.sleep"), t("in.gap.sleep"), "/checkin"),
    ...gap("rest", "restingHeartRate", none("restingHeartRate"), t("in.m.restingHeartRate"), t("in.gap.restingHeartRate"), "/checkin"),
    ...gap("rest", "hrv", none("hrvRmssd", "hrvSdnn", "hrvUnspecified"), t("in.gap.hrv"), t("in.gap.hrvBody"), "/checkin"),
    ...gap("feelings", "feelings", none("mood", "energy", "stress", "sleepQuality"), t("in.gap.feelings"), t("in.gap.feelingsBody"), "/progress/wellbeing"),
    ...gap("feelings", "soreness", !sore, t("in.gap.soreness"), t("in.gap.sorenessBody"), "/progress/soreness"),
  ];
}

/** The two dates of a period chosen by hand. A pair that cannot be a period is explained next to the field and the address keeps the last good one. */
function RangePicker({ choice, yesterday, f, onChange }: { readonly choice: PeriodChoice; readonly yesterday: IsoDate; readonly f: InsightsFormat; readonly onChange: (from: string, to: string) => void }) {
  const [draft, setDraft] = useState<{ readonly from: string; readonly to: string } | null>(null);
  const shown = draft ?? choice;
  const problem = draft === null ? null : rangeProblem(draft.from, draft.to, yesterday);
  const edit = (next: { readonly from: string; readonly to: string }): void => {
    if (rangeProblem(next.from, next.to, yesterday) === null) {
      setDraft(null);
      onChange(next.from, next.to);
    } else setDraft(next);
  };
  return (
    <div className={styles["range"]}>
      <Field label={f.t("in.from")} type="date" value={shown.from} max={yesterday} onChange={(e) => edit({ from: e.target.value, to: shown.to })} {...(problem === null ? {} : { error: f.tf(`in.range.${problem}`, { max: MAX_CUSTOM_DAYS }) })} />
      <Field label={f.t("in.to")} type="date" value={shown.to} max={yesterday} onChange={(e) => edit({ from: shown.from, to: e.target.value })} />
    </div>
  );
}
