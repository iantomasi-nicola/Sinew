import { addDays, type IsoDate } from "@sinew/domain";
import { buttonClassName, Callout, Chip, DayStrip, ErrorState, GapList, List, PageHeader, Section, SegmentedControl, Skeleton, type GapListItem } from "@sinew/ui";
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { formatShortDay, todayIso } from "../checkin/format";
import { useMealFormat } from "../mealplan/format";
import { MEALPLAN_CORE } from "../mealplan/messages-core";
import { BodyArea, FeelingsArea, FoodArea, RestArea, TimeRow, TrainingArea, windowText } from "./Areas";
import { useInsightsFeed } from "./feed";
import { againstYear, useInsightsFormat, type InsightsFormat } from "./format";
import styles from "./Insights.module.css";
import { PERIODS, sorenessInsight, type Measure } from "./model";
import { MAX_CUSTOM_DAYS, parsePeriod, periodParams, periodQuery, rangeProblem, rememberPeriod, shortcutRange, SHORTCUTS, type PeriodChoice } from "./period";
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
  const base = useInsightsFormat();
  const [params, setParams] = useSearchParams();
  const area = AREAS.find((a) => a === params.get("area")) ?? null;
  const today = todayIso(runtime.data.ctx.now());
  const yesterday = addDays(today, -1);
  const { choice, rejected } = parsePeriod(periodParams(params), yesterday);
  const { days, to } = choice;
  const f = againstYear(base, days);
  const { t, tf } = f;

  const feed = useInsightsFeed(runtime, to, days);

  const set = (key: string, value: string): void => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next, { replace: true });
  };
  /** The period the person chose goes in the address and is remembered on this device for the next visit. */
  const apply = (next: URLSearchParams): void => {
    rememberPeriod(parsePeriod(next, yesterday).choice);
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
    apply(next);
  };
  const setPeriod = (from: string, end: string): void => {
    const next = new URLSearchParams(params);
    next.delete("days");
    next.set("from", from);
    next.set("to", end);
    apply(next);
  };
  const query = periodQuery(choice);
  const header = area === null ? <PageHeader back={<BackLink to="/progress">{t("in.back")}</BackLink>} title={t("in.title")} subtitle={t("in.lead")} /> : <PageHeader back={<BackLink to={`/progress/insights?${query}`}>{t("in.backInsights")}</BackLink>} title={t(`in.area.${area}`)} />;

  if (feed.status === "failed")
    return (
      <>
        {header}
        <ErrorState retry title={t("in.failed")}>{t("in.failedBody")}</ErrorState>
      </>
    );
  if (feed.status === "loading")
    return (
      <>
        {header}
        <Skeleton height="12rem" />
      </>
    );
  if (feed.status === "diary")
    return (
      <>
        {header}
        <ErrorState title={t("in.diary")}>{t("in.diaryBody")}</ErrorState>
      </>
    );

  const name = choice.preset === null ? `${formatShortDay(choice.from, f.locale)} – ${formatShortDay(choice.to, f.locale)}` : t(`in.period.${choice.preset}`);
  const { data, values, training, soreness: sore, unreadable } = feed;
  const props: AreaProps = { f, values, to, days, name };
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
      {area === null && (
        <Link to={`/progress/insights/recap?${query}`} className={buttonClassName("tonal")}>
          {t("in.recap.open")}
        </Link>
      )}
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

/**
 * The two days of a period chosen by hand, each on the app's own week strip (no native date field, whose text follows the browser and not the app).
 * One end moving past the other takes it along, so the order is never wrong; a period that is too long is explained under the strips and the address keeps the last good one.
 */
function RangePicker({ choice, yesterday, f, onChange }: { readonly choice: PeriodChoice; readonly yesterday: IsoDate; readonly f: InsightsFormat; readonly onChange: (from: string, to: string) => void }) {
  const { dayStrip } = useMealFormat(MEALPLAN_CORE);
  const [draft, setDraft] = useState<{ readonly from: IsoDate; readonly to: IsoDate } | null>(null);
  const shown = draft ?? choice;
  const jump = { previousYear: f.t("in.jump.previousYear"), previousMonth: f.t("in.jump.previousMonth"), nextMonth: f.t("in.jump.nextMonth"), nextYear: f.t("in.jump.nextYear"), previousYearShort: f.t("in.jump.year"), previousMonthShort: f.t("in.jump.month"), nextMonthShort: f.t("in.jump.month"), nextYearShort: f.t("in.jump.year") };
  const problem = draft === null ? null : rangeProblem(draft.from, draft.to, yesterday);
  const edit = (next: { readonly from: IsoDate; readonly to: IsoDate }): void => {
    if (rangeProblem(next.from, next.to, yesterday) === null) {
      setDraft(null);
      onChange(next.from, next.to);
    } else setDraft(next);
  };
  return (
    <>
      <div className={styles["chips"]} role="group" aria-label={f.t("in.shortcuts")}>
        {SHORTCUTS.map((shortcut) => {
          const range = shortcutRange(shortcut, yesterday);
          return range === null ? null : (
            <Chip key={shortcut} selected={range.from === choice.from && range.to === choice.to} onToggle={() => edit(range)}>
              {f.t(`in.shortcut.${shortcut}`)}
            </Chip>
          );
        })}
      </div>
      <div className={styles["range"]}>
        <DayStrip label={f.t("in.from")} anchor={shown.from} value={shown.from} max={yesterday} format={dayStrip} jump={jump} onChange={(from) => edit({ from, to: from > shown.to ? from : shown.to })} />
        <DayStrip label={f.t("in.to")} anchor={shown.to} value={shown.to} max={yesterday} format={dayStrip} jump={jump} onChange={(to) => edit({ from: to < shown.from ? to : shown.from, to })} />
      </div>
      {problem !== null && (
        <p className={styles["problem"]} role="alert">
          {f.tf(`in.range.${problem}`, { max: MAX_CUSTOM_DAYS })}
        </p>
      )}
    </>
  );
}
