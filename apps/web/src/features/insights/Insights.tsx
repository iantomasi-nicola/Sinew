import { addDays, type IsoDate } from "@sinew/domain";
import { buttonClassName, ErrorState, GapList, List, PageHeader, Section, SegmentedControl, Skeleton, type GapListItem } from "@sinew/ui";
import { useMemo, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { todayIso } from "../checkin/format";
import { useSoreness, useWellnessDays } from "../lifestyle/data";
import { useBodyData } from "../progress/data";
import { buildLog } from "../training/log";
import { BodyArea, FeelingsArea, FoodArea, RestArea, TimeRow, TrainingArea, windowText } from "./Areas";
import { useInsightsFormat } from "./format";
import styles from "./Insights.module.css";
import { measureValues, PERIODS, sorenessInsight, trainingInsight, type Measure, type Period } from "./model";
import { hasData, MeasureRow, type AreaProps } from "./parts";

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
  const days: Period = PERIODS.find((p) => String(p) === params.get("days")) ?? 28;
  const body = useBodyData(runtime);
  const wellness = useWellnessDays(runtime);
  const soreness = useSoreness(runtime);
  const today = todayIso(runtime.data.ctx.now());
  const to = addDays(today, -1);

  const data = body.status === "ready" ? body.data : null;
  const feelings = wellness.status === "ready" ? wellness.days : null;
  const values = useMemo(() => (data === null || feelings === null ? null : measureValues(data, feelings, to)), [data, feelings, to]);
  const entries = useMemo(() => (data === null ? [] : buildLog(data.sessions, data.activities).entries), [data]);
  const training = useMemo(() => trainingInsight(entries, to, days), [entries, to, days]);

  const set = (key: string, value: string): void => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next, { replace: true });
  };
  const header = area === null ? <PageHeader back={<BackLink to="/progress">{t("in.back")}</BackLink>} title={t("in.title")} subtitle={t("in.lead")} /> : <PageHeader back={<BackLink to={`/progress/insights?days=${days}`}>{t("in.backInsights")}</BackLink>} title={t(`in.area.${area}`)} />;

  if (body.status === "failed" || wellness.status === "failed" || soreness.status === "failed")
    return (
      <>
        {header}
        <ErrorState title={t("in.failed")}>{t("in.failedBody")}</ErrorState>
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

  const props: AreaProps = { f, values, to, days };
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
        return <TrainingArea area={props} insight={training} data={data} endMs={endOfDay(today)} />;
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
                        <Link to={`/progress/insights?area=${a}&days=${days}`} className={buttonClassName("text")} aria-label={tf("in.detailsOf", { area: name })}>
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
      <SegmentedControl label={t("in.period")} value={String(days)} options={PERIODS.map((p) => ({ value: String(p), label: t(`in.period.${p}`) }))} onChange={(v) => set("days", v)} />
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
