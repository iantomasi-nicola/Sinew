import { addDays } from "@sinew/domain";
import { Button, Callout, ErrorState, PageHeader, Skeleton } from "@sinew/ui";
import { useEffect } from "react";
import { useSearchParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { formatShortDay, todayIso } from "../checkin/format";
import { BodyFigures, FeelingsFigures, FoodFigures, RestFigures, SorenessSection, SportList, TrainingFigures, windowText } from "./Areas";
import { useInsightsFeed } from "./feed";
import { againstYear, formatDayWithYear, useInsightsFormat } from "./format";
import insights from "./Insights.module.css";
import styles from "./Recap.module.css";
import { hasData, type AreaProps } from "./parts";
import { parsePeriod, periodParams, periodQuery } from "./period";
import { sorenessInsight, type Measure } from "./model";
import { SOURCES } from "./sources";

const AREA_MEASURES: Readonly<Record<"body" | "food" | "rest" | "feelings", readonly Measure[]>> = {
  body: ["weight", "bodyFat"],
  food: ["kcal", "protein", "carbs", "fat", "water"],
  rest: ["sleep", "restingHeartRate", "hrvRmssd", "hrvSdnn", "hrvUnspecified"],
  feelings: ["mood", "energy", "stress", "sleepQuality", "doms"],
};

/**
 * `/progress/insights/recap` — the numbers of Insights for one period on a single sheet to print or save as PDF with the browser's own print.
 * It reads the same feed and writes the same rows as the trends (no number is calculated here), and holds no photo and no free note.
 */
export function Recap() {
  return <WithRuntime>{(runtime) => <Screen runtime={runtime} />}</WithRuntime>;
}

function Screen({ runtime }: { readonly runtime: AppRuntime }) {
  const base = useInsightsFormat();
  const [params] = useSearchParams();
  const today = todayIso(runtime.data.ctx.now());
  const { choice } = parsePeriod(periodParams(params), addDays(today, -1));
  const { days, to } = choice;
  const f = againstYear(base, days);
  const { t, tf } = f;
  const feed = useInsightsFeed(runtime, to, days);
  // The words of the running header on paper (`@page` in the stylesheet cannot read the screen's language): set on the page while this one is open.
  const printTitle = t("in.recap.title");
  const printPeriod = `${formatDayWithYear(choice.from, f.locale)} – ${formatDayWithYear(choice.to, f.locale)}`;
  const printMade = tf("in.recap.madeShort", { date: formatDayWithYear(today, f.locale) });
  useEffect(() => {
    const root = document.documentElement.style;
    const words = { "--print-title": printTitle, "--print-period": printPeriod, "--print-made": printMade };
    for (const [name, text] of Object.entries(words)) root.setProperty(name, JSON.stringify(text));
    return () => Object.keys(words).forEach((name) => root.removeProperty(name));
  }, [printTitle, printPeriod, printMade]);
  const back = <BackLink to={`/progress/insights?${periodQuery(choice)}`}>{t("in.backInsights")}</BackLink>;
  const header = <PageHeader back={back} title={t("in.recap.title")} />;

  if (feed.status === "failed")
    return (
      <>
        {header}
        <ErrorState title={t("in.failed")}>{t("in.failedBody")}</ErrorState>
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

  const { data, values, training, soreness, unreadable } = feed;
  const name = choice.preset === null ? `${formatShortDay(choice.from, f.locale)} – ${formatShortDay(choice.to, f.locale)}` : t(`in.period.${choice.preset}`);
  const area: AreaProps = { f, values, to, days, name };
  const endMs = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10))).getTime() - 1;
  const has = (key: keyof typeof AREA_MEASURES): boolean => AREA_MEASURES[key].some((m) => hasData(m, area));
  const sore = sorenessInsight(soreness, to, days) !== null;
  const anything = has("body") || has("food") || has("rest") || has("feelings") || training !== null || sore;

  return (
    <>
      <PageHeader back={back} title={t("in.recap.title")} subtitle={printPeriod} />
      <div className={styles["sheet"]}>
        <div className={styles["noPrint"]}>
          <Button onClick={() => window.print()}>{t("in.recap.print")}</Button>
          <p className={insights["note"]}>{t("in.recap.printHint")}</p>
        </div>
        <p className={insights["note"]}>{windowText(area)}</p>
        {!anything && <Callout title={t("in.recap.empty")}>{t("in.recap.emptyBody")}</Callout>}
        {has("body") && <BodyFigures area={area} title={t("in.area.body")} />}
        {has("food") && <FoodFigures area={area} data={data} title={t("in.area.food")} />}
        {training !== null && (
          <>
            <TrainingFigures area={area} insight={training} data={data} endMs={endMs} title={t("in.area.training")} />
            <SportList area={area} insight={training} />
          </>
        )}
        {has("rest") && <RestFigures area={area} title={t("in.area.rest")} />}
        {has("feelings") && <FeelingsFigures area={area} title={t("in.area.feelings")} />}
        <SorenessSection area={area} soreness={soreness} />
        <div className={styles["sheetNotes"]}>
          <h2 className={styles["noteTitle"]}>{t("in.recap.data")}</h2>
          <p>{t("in.recap.dataBody")}</p>
          {unreadable > 0 && <p>{tf("in.unreadable", { count: unreadable })}</p>}
          {has("rest") && (
            <>
              <p>{t("in.how.sources")}</p>
              <ul>
                {SOURCES.map((s) => (
                  <li key={s.pmid}>{`${s.text}, doi:${s.doi}`}</li>
                ))}
              </ul>
            </>
          )}
          <p>{t("in.recap.privacy")}</p>
          <p>
            <strong>{t("in.recap.medical")}</strong>
          </p>
          <p>{tf("in.recap.made", { date: formatDayWithYear(today, f.locale) })}</p>
        </div>
      </div>
    </>
  );
}
