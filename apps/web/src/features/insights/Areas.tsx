import { addDays, type IsoDate, type SorenessDay } from "@sinew/domain";
import { BarChart, Disclosure, List, ProvenanceBadge, Section } from "@sinew/ui";
import type { ReactNode } from "react";
import { useCatalog } from "../../i18n/catalog";
import { dateTimeFormat } from "../../i18n/intl";
import { formatNumber, formatShortDay } from "../checkin/format";
import { LIFESTYLE_MESSAGES } from "../lifestyle/messages";
import type { BodyData } from "../progress/data";
import { useTrainingFormat } from "../training/format";
import { formatDayWithYear } from "./format";
import styles from "./Insights.module.css";
import type { InsightsKey } from "./messages";
import { chartMode, observedNeeds, YEAR_SHIFT, yearEarlierFits, shortNightsIn, sorenessInsight, strengthInsight, weekdayMeans, type Measure, type TrainingInsight, type TrainingTotals } from "./model";
import { ChartSection, FigureRow, hasData, MeasureRow, type AreaProps } from "./parts";
import { SOURCES } from "./sources";

export interface ScreenProps {
  readonly area: AreaProps;
  readonly chosen: string | null;
  readonly onChoose: (measure: Measure) => void;
}

/** The figures in a band above the charts, and the charts side by side under them (two balanced columns on a desktop): no column is ever left empty beside a taller one (SNW-7002). How it is calculated closes the page. */
function Layout({ figures, charts, how }: { readonly figures: ReactNode; readonly charts: ReactNode; readonly how: ReactNode }) {
  return (
    <>
      <div className={styles["layout"]}>
        <div className={styles["band"]}>{figures}</div>
        <div className={styles["band"]}>{charts}</div>
      </div>
      {how}
    </>
  );
}

function How({ area, lines, sources = [] }: { readonly area: AreaProps; readonly lines: readonly InsightsKey[]; readonly sources?: readonly (typeof SOURCES)[number][] }) {
  const { t } = area.f;
  return (
    <Disclosure title={t("in.how")}>
      <div className={styles["how"]}>
        {[...lines, "in.how.year" as const].map((key) => (
          <p key={key}>{t(key)}</p>
        ))}
        {sources.length > 0 && (
          <>
            <p>{t("in.how.sources")}</p>
            <ul>
              {sources.map((s) => (
                <li key={s.pmid}>
                  <a href={`https://doi.org/${s.doi}`} target="_blank" rel="noreferrer">
                    {s.text}
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Disclosure>
  );
}

const present = (measures: readonly Measure[], area: AreaProps): readonly Measure[] => measures.filter((m) => hasData(m, area));

/** The figures of an area are shared with the printable recap: one place writes every number. */
export function BodyFigures({ area, title = area.f.t("in.averages"), wide = false }: { readonly area: AreaProps; /** The recap puts every area on one page, so each needs its own name. */ readonly title?: string; /** The list is the only one of its band: on a wide desktop its rows run in two columns. */ readonly wide?: boolean }) {
  const measures = present(["weight", "bodyFat"], area);
  if (measures.length === 0) return null;
  return (
    <Section title={title}>
      <List label={title} wide={wide}>
        {measures.map((m) => (
          <MeasureRow key={m} measure={m} area={area} />
        ))}
      </List>
    </Section>
  );
}

export function BodyArea({ area, chosen, onChoose }: ScreenProps) {
  const measures = present(["weight", "bodyFat"], area);
  if (measures.length === 0) return null;
  return (
    <Layout
      figures={<BodyFigures wide area={area} />}
      charts={<ChartSection measures={measures} chosen={chosen} onChoose={onChoose} area={area} />}
      how={<How area={area} lines={["in.how.mean", "in.how.compare", "in.how.bodyFat"]} />}
    />
  );
}

export function FoodFigures({ area, data, title = area.f.t("in.averages"), wide = false }: { readonly area: AreaProps; readonly data: BodyData; readonly title?: string; /** The list is the only one of its band: on a wide desktop its rows run in two columns. */ readonly wide?: boolean }) {
  const { f, to, days } = area;
  const measures = present(["kcal", "protein", "carbs", "fat", "water"], area);
  if (measures.length === 0) return null;
  const need = observedNeeds(data, to, days);
  return (
    <Section title={title}>
      <List label={title} wide={wide}>
        {measures.map((m) => (
          <MeasureRow key={m} measure={m} area={area} />
        ))}
        {need.current !== null && (
          <FigureRow
            title={
              <>
                {f.t("in.need")} <ProvenanceBadge provenance={need.current.provenance} label={f.t(`in.prov.${need.current.provenance}`)} />
              </>
            }
            lines={[
              f.tf("in.needNote", { days: need.current.windowDays, sigma: need.current.sigma === null ? "?" : f.number(need.current.sigma, 0) }),
              ...(need.previous === null ? [] : [f.tf("in.needBefore", { value: f.measure("kcal").text(need.previous.kcal) })]),
            ]}
            value={f.measure("kcal").text(need.current.kcal)}
            change={need.previous === null ? undefined : f.measure("kcal").change(need.current.kcal, need.previous.kcal)}
          />
        )}
      </List>
    </Section>
  );
}

export function FoodArea({ area, chosen, onChoose, data }: ScreenProps & { readonly data: BodyData }) {
  const { f, values, to, days } = area;
  const measures = present(["kcal", "protein", "carbs", "fat", "water"], area);
  if (measures.length === 0) return null;
  const weekdays = weekdayMeans(values.kcal, to, days);
  // 5 January 1970 was a Monday.
  const weekday = (i: number): string => dateTimeFormat(f.locale, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(1970, 0, 5 + i)));
  return (
    <Layout
      figures={<FoodFigures wide area={area} data={data} />}
      charts={
        <>
          <ChartSection measures={measures} chosen={chosen} onChoose={onChoose} area={area} />
          {weekdays !== null && weekdays.some((w) => w.mean !== null) && (
            <Section title={f.t("in.weekday")} description={f.t("in.weekdayBody")}>
              <BarChart
                bars={weekdays.map((w) => ({ label: weekday(w.weekday), value: w.mean }))}
                label={f.tf("in.weekdayChart", { period: area.name })}
                headers={{ category: f.t("in.weekdayHeader"), value: f.t("in.c.kcal") }}
                missingLabel={f.t("in.few")}
                loadingLabel={f.t("in.chart.loading")}
                emptyLabel={f.t("in.chart.empty")}
                tableLabel={f.t("in.chart.table")}
                hintLabel={f.t("in.chart.hint")}
                formatValue={(v) => f.number(v, 0)}
              />
            </Section>
          )}
        </>
      }
      how={<How area={area} lines={["in.how.mean", "in.how.compare", "in.how.food"]} />}
    />
  );
}

/** A total next to the one of the period before; the change only when the log covers that whole period. */
function TotalRow({ area, title, note, now, before, year, covered, write, change }: { readonly area: AreaProps; readonly title: string; readonly note?: string; readonly now: number; /** `null`: not recorded in that period. */ readonly before: number | null; /** The same dates a year earlier; `undefined` when the log does not reach back that far (nothing is said). */ readonly year?: number | null | undefined; /** Whether the log covers the whole period before. */ readonly covered: boolean; readonly write: (v: number) => string; readonly change: (now: number, before: number) => string }) {
  const { f } = area;
  // A log that does not reach back over the period before is said once above the list, not on every row.
  const line = !covered ? [] : [before === null ? f.t("in.beforeNone") : f.tf("in.t.before", { value: write(before) })];
  const yearLine = year === undefined ? [] : [year === null ? f.t("in.yearAgoNone") : f.tf("in.t.year", { value: write(year) })];
  return <FigureRow title={title} lines={[...(note === undefined ? [] : [note]), ...line, ...yearLine]} value={write(now)} change={!covered || before === null ? undefined : change(now, before)} />;
}

export function TimeRow({ area, title, now, before, year, quiet = false }: { readonly area: AreaProps; readonly title: string; readonly now: TrainingTotals; readonly before: TrainingTotals | null; readonly year?: TrainingTotals | null | undefined; /** The log not covering the period before is said once above the list. */ readonly quiet?: boolean }) {
  const { f } = area;
  const sessions = (n: number): string => (n === 1 ? f.t("in.t.sessionsOne") : f.tf("in.t.sessionsMany", { n }));
  return (
    <FigureRow
      title={title}
      lines={[sessions(now.sessions), ...(before === null ? (quiet ? [] : [f.t("in.t.uncovered")]) : [f.tf("in.t.before", { value: `${f.time(before.seconds)}, ${sessions(before.sessions)}` })]), ...(year == null ? [] : [f.tf("in.t.year", { value: `${f.time(year.seconds)}, ${sessions(year.sessions)}` })])]}
      value={f.time(now.seconds)}
      change={before === null ? undefined : f.timeChange(now.seconds, before.seconds)}
    />
  );
}

/** The totals of the period; when the log does not reach back over the period before, that is said once under the title, not on every row. */
export function TrainingFigures({ area, insight, data, endMs, title = area.f.t("in.t.totals") }: { readonly area: AreaProps; readonly insight: TrainingInsight; readonly data: BodyData; readonly endMs: number; readonly title?: string }) {
  const { f, days } = area;
  const strength = strengthInsight(data, days, endMs);
  const { current, previous, lastYear } = insight;
  const km = (v: number): string => f.tf("in.u.km", { v: formatNumber(v / 1000, f.locale, 1, 1) });
  const count = (v: number): string => f.number(v, 0);
  const kg = (v: number): string => f.tf("in.u.kg", { v: f.number(v, 0) });
  const plain = (a: number, b: number): string => f.change(a, b, 0, "in.u.plain");
  const volume = strength?.current.volumeKg ?? null;
  return (
    <Section title={title} {...(previous === null ? { description: f.t("in.t.uncovered") } : {})}>
      <List label={title}>
        <TotalRow area={area} title={f.t("in.t.time")} now={current.seconds} before={previous?.seconds ?? null} year={lastYear?.seconds} covered={previous !== null} write={f.time} change={f.timeChange} />
        <TotalRow area={area} title={f.t("in.t.sessions")} now={current.sessions} before={previous?.sessions ?? null} year={lastYear?.sessions} covered={previous !== null} write={count} change={plain} />
        {current.meters !== null && (
          <TotalRow area={area} title={f.t("in.t.distance")} now={current.meters} before={previous?.meters ?? null} year={lastYear === null ? undefined : lastYear.meters} covered={previous !== null} write={km} change={(a, b) => f.change(a / 1000, b / 1000, 1, "in.u.km")} />
        )}
        {strength !== null && <TotalRow area={area} title={f.t("in.t.sets")} now={strength.current.sets} before={strength.previous?.sets ?? null} year={strength.lastYear?.sets} covered={strength.previous !== null} write={count} change={plain} />}
        {volume !== null && <TotalRow area={area} title={f.t("in.t.volume")} note={f.t("in.t.volumeNote")} now={volume} before={strength?.previous?.volumeKg ?? null} year={strength === null || strength.lastYear === null ? undefined : strength.lastYear.volumeKg} covered={strength !== null && strength.previous !== null} write={kg} change={(a, b) => f.change(a, b, 0, "in.u.kg")} />}
      </List>
    </Section>
  );
}

/** Time by sport; the note about the log not covering the period before sits once above the totals. */
export function SportList({ area, insight }: { readonly area: AreaProps; readonly insight: TrainingInsight }) {
  const { f } = area;
  const { sport } = useTrainingFormat();
  if (insight.sports.length === 0) return null;
  return (
    <Section title={f.t("in.t.sport")}>
      <List label={f.t("in.t.sport")}>
        {insight.sports.map((row) => (
          <TimeRow key={row.sport ?? ""} area={area} quiet title={row.sport === null ? f.t("in.t.live") : sport(row.sport)} now={row.current} before={row.previous} />
        ))}
      </List>
    </Section>
  );
}

export function TrainingArea({ area, insight, data, endMs }: { readonly area: AreaProps; readonly insight: TrainingInsight | null; readonly data: BodyData; readonly endMs: number }) {
  const { f, days } = area;
  if (insight === null) return null;
  const daily = chartMode(days) === "day";
  return (
    <Layout
      figures={
        <>
          <TrainingFigures area={area} insight={insight} data={data} endMs={endMs} />
          <SportList area={area} insight={insight} />
        </>
      }
      charts={
        <>
          <Section title={f.t("in.t.time")}>
            <BarChart
              bars={insight.buckets.map((b) => ({ label: formatShortDay(b.day, f.locale), value: b.seconds === null ? null : Math.round(b.seconds / 60) }))}
              label={f.tf(daily ? "in.t.chartDay" : "in.t.chartWeek", { period: area.name })}
              headers={{ category: f.t(daily ? "in.chart.day" : "in.chart.week"), value: f.t("in.t.minutes") }}
              missingLabel={f.t("in.chart.missing")}
              loadingLabel={f.t("in.chart.loading")}
              emptyLabel={f.t("in.chart.empty")}
              tableLabel={f.t("in.chart.table")}
              hintLabel={f.t("in.chart.hint")}
              formatValue={(v) => f.number(v, 0)}
            />
          </Section>
        </>
      }
      how={<How area={area} lines={["in.how.training", "in.t.hidden"]} />}
    />
  );
}

export function RestFigures({ area, title = area.f.t("in.averages"), wide = false }: { readonly area: AreaProps; /** The recap puts every area on one page, so each needs its own name. */ readonly title?: string; /** The list is the only one of its band: on a wide desktop its rows run in two columns. */ readonly wide?: boolean }) {
  const { f, values, to, days } = area;
  const measures = present(["sleep", "restingHeartRate", "hrvRmssd", "hrvSdnn", "hrvUnspecified"], area);
  if (measures.length === 0) return null;
  const nights = shortNightsIn(values.sleep, to, days);
  return (
    <Section title={title}>
      <List label={title} wide={wide}>
        {measures.map((m) => (
          <MeasureRow key={m} measure={m} area={area} />
        ))}
        {nights.current !== null && (
          <FigureRow
            title={f.t("in.s.short")}
            lines={[f.t("in.s.shortNote"), nights.previous === null ? f.t("in.beforeNone") : f.tf("in.s.shortBefore", { n: nights.previous.short, total: nights.previous.recorded })]}
            value={f.tf("in.s.of", { n: nights.current.short, total: nights.current.recorded })}
          />
        )}
      </List>
    </Section>
  );
}

export function RestArea({ area, chosen, onChoose }: ScreenProps) {
  const measures = present(["sleep", "restingHeartRate", "hrvRmssd", "hrvSdnn", "hrvUnspecified"], area);
  if (measures.length === 0) return null;
  return (
    <Layout
      figures={<RestFigures wide area={area} />}
      charts={<ChartSection measures={measures} chosen={chosen} onChoose={onChoose} area={area} />}
      how={<How area={area} lines={["in.how.mean", "in.how.compare", "in.how.sleep", "in.how.hrv"]} sources={SOURCES} />}
    />
  );
}

export function FeelingsFigures({ area, title = area.f.t("in.averages"), wide = false }: { readonly area: AreaProps; /** The recap puts every area on one page, so each needs its own name. */ readonly title?: string; /** The list is the only one of its band: on a wide desktop its rows run in two columns. */ readonly wide?: boolean }) {
  const measures = present(["mood", "energy", "stress", "sleepQuality", "doms"], area);
  if (measures.length === 0) return null;
  return (
    <Section title={title}>
      <List label={title} wide={wide}>
        {measures.map((m) => (
          <MeasureRow key={m} measure={m} area={area} />
        ))}
      </List>
    </Section>
  );
}

export function SorenessSection({ area, soreness, wide = false }: { readonly area: AreaProps; readonly soreness: readonly SorenessDay[]; /** Alone in its band: on a wide desktop its rows run in two columns. */ readonly wide?: boolean }) {
  const { f, to, days } = area;
  const names = useCatalog(LIFESTYLE_MESSAGES);
  const sore = sorenessInsight(soreness, to, days);
  if (sore === null) return null;
  return (
    <Section title={f.t("in.sore")} description={f.t("in.soreNote")}>
      {sore.rows.length === 0 ? (
        <p className={styles["note"]}>{f.tf("in.soreNone", { n: sore.recordedDays })}</p>
      ) : (
        <List label={f.t("in.sore")} wide={wide}>
          {sore.rows.map((r) => (
            <FigureRow
              key={r.group}
              title={names(`sr.group.${r.group}`)}
              lines={[sore.previousRecordedDays === 0 ? f.t("in.beforeNone") : f.tf("in.s.shortBefore", { n: r.previous, total: sore.previousRecordedDays })]}
              value={f.tf("in.s.of", { n: r.current, total: sore.recordedDays })}
            />
          ))}
        </List>
      )}
    </Section>
  );
}

export function FeelingsArea({ area, chosen, onChoose, soreness }: ScreenProps & { readonly soreness: readonly SorenessDay[] }) {
  const { to, days } = area;
  const measures = present(["mood", "energy", "stress", "sleepQuality", "doms"], area);
  const sore = sorenessInsight(soreness, to, days);
  if (measures.length === 0 && sore === null) return null;
  return (
    <Layout
      figures={
        <>
          <FeelingsFigures area={area} wide={sore === null} />
          <SorenessSection area={area} soreness={soreness} wide={measures.length === 0} />
        </>
      }
      charts={<ChartSection measures={measures} chosen={chosen} onChoose={onChoose} area={area} />}
      how={<How area={area} lines={["in.how.mean", "in.how.compare", "in.how.feelings"]} />}
    />
  );
}

/** «26 nov – 23 dic, a confronto con …»: the two windows in words. */
export function windowText({ f, to, days }: AreaProps): string {
  // A date is never broken over two lines («18» / «dic 2025»): its spaces do not wrap.
  const whole = (text: string): string => text.replaceAll(" ", "\u00a0");
  const day = (d: IsoDate): string => whole(formatShortDay(d, f.locale));
  // A year earlier is written with its year: «11 nov – 25 dic» would read as later than the period it is compared with.
  const withYear = (d: IsoDate): string => whole(formatDayWithYear(d, f.locale));
  // From 183 days the only comparison is the same dates a year earlier, and the dates carry their year: «27 dic – 24 dic» would not say which December.
  if (!yearEarlierFits(days)) return f.tf("in.window.year", { from: withYear(addDays(to, -(days - 1))), to: withYear(to), yfrom: withYear(addDays(to, -(days - 1 + YEAR_SHIFT))), yto: withYear(addDays(to, -YEAR_SHIFT)) });
  return f.tf("in.window", {
    from: day(addDays(to, -(days - 1))),
    to: day(to),
    pfrom: day(addDays(to, -(2 * days - 1))),
    pto: day(addDays(to, -days)),
    yfrom: withYear(addDays(to, -(days - 1 + YEAR_SHIFT))),
    yto: withYear(addDays(to, -YEAR_SHIFT)),
  });
}
