import type { IsoDate } from "@sinew/domain";
import { Callout, LineChart, ListItem, Section, SegmentedControl } from "@sinew/ui";
import type { ReactNode } from "react";
import { formatShortDay } from "../checkin/format";
import type { InsightsFormat } from "./format";
import styles from "./Insights.module.css";
import { chartPoints, compareMeasure, type Measure, type MeasureValues, type Period } from "./model";

export interface AreaProps {
  readonly f: InsightsFormat;
  readonly values: MeasureValues;
  readonly to: IsoDate;
  readonly days: Period;
}

const NOTES = { bodyFat: "in.note.bodyFat", hrvUnspecified: "in.note.hrvUnspecified" } as const satisfies Partial<Record<Measure, string>>;

/** Whether anything was recorded for a measure in the period or in the one before. */
export function hasData(measure: Measure, { values, to, days }: AreaProps): boolean {
  const c = compareMeasure(measure, values[measure], to, days);
  return c.current.recordedDays > 0 || c.previous.recordedDays > 0;
}

/** One figure as a row: the mean and the change at the end; how many days it rests on and the period before under the name. */
export function FigureRow({ title, lines, value, change }: { readonly title: ReactNode; readonly lines: readonly string[]; readonly value: string; readonly change?: string | undefined }) {
  return (
    <ListItem
      title={title}
      description={lines.map((line) => (
        <span key={line}>{line}</span>
      ))}
      value={value}
      {...(change === undefined ? {} : { valueNote: change })}
    />
  );
}

export function MeasureRow({ measure, area }: { readonly measure: Measure; readonly area: AreaProps }) {
  const { f, values, to, days } = area;
  const c = compareMeasure(measure, values[measure], to, days);
  const write = f.measure(measure);
  const note = measure in NOTES ? [f.t(NOTES[measure as keyof typeof NOTES])] : [];
  const before =
    c.previous.recordedDays === 0
      ? f.t("in.beforeNone")
      : c.previous.mean === null
        ? f.tf("in.beforeFew", { n: c.previous.recordedDays, days })
        : f.tf("in.before", { value: write.text(c.previous.mean), n: c.previous.recordedDays, days });
  return (
    <FigureRow
      title={f.t(`in.m.${measure}`)}
      lines={[...note, f.tf("in.days", { n: c.current.recordedDays, days }), before]}
      value={c.current.mean === null ? "–" : write.text(c.current.mean)}
      change={c.comparable && c.current.mean !== null && c.previous.mean !== null ? write.change(c.current.mean, c.previous.mean) : f.t("in.few")}
    />
  );
}

const CHART_LABEL = { 7: "in.chartOf", 28: "in.chartRolling", 84: "in.chartWeekly" } as const satisfies Record<Period, string>;
const CHART_HEADER = { 7: "in.chart.day", 28: "in.chart.rolling", 84: "in.chart.week" } as const satisfies Record<Period, string>;

/** The chart of one measure: this period over the one before, on the same dates, with its table in a closed section. */
function PeriodChart({ measure, area }: { readonly measure: Measure; readonly area: AreaProps }) {
  const { f, values, to, days } = area;
  const points = chartPoints(measure, values[measure], to, days);
  const write = f.measure(measure);
  if (points.current.filter((p) => p.y !== null).length < 2) return <Callout title={f.t("in.chart.few")}>{f.t("in.chart.fewBody")}</Callout>;
  const plotted = (list: typeof points.current) => list.map((p) => ({ x: p.x, y: p.y === null ? null : write.plot(p.y) }));
  const previous = points.previous.some((p) => p.y !== null) ? [{ id: "previous", label: f.t("in.chart.previous"), connectGaps: true, points: plotted(points.previous) }] : [];
  return (
    <>
      {days !== 7 && <p className={styles["note"]}>{f.t(days === 28 ? "in.chart.rollingBody" : "in.chart.weekBody")}</p>}
      <LineChart
        label={f.tf(CHART_LABEL[days], { measure: f.t(`in.m.${measure}`), unit: write.unitName, period: f.t(`in.period.${days}`) })}
        xHeader={f.t(CHART_HEADER[days])}
        missingLabel={f.t("in.chart.missing")}
        emptyLabel={f.t("in.chart.empty")}
        loadingLabel={f.t("in.chart.loading")}
        tableLabel={f.t("in.chart.table")}
        hintLabel={f.t("in.chart.hint")}
        formatX={(iso) => formatShortDay(iso as IsoDate, f.locale)}
        formatY={write.tick}
        series={[{ id: "current", label: f.t("in.chart.now"), connectGaps: true, points: plotted(points.current) }, ...previous]}
      />
    </>
  );
}

/** The chart section of an area: which measure (kept in the address), then its chart. */
export function ChartSection({ measures, chosen, onChoose, area }: { readonly measures: readonly Measure[]; readonly chosen: string | null; readonly onChoose: (measure: Measure) => void; readonly area: AreaProps }) {
  const { f } = area;
  const first = measures[0];
  if (first === undefined) return null;
  const measure = measures.find((m) => m === chosen) ?? first;
  return (
    <Section title={measures.length > 1 ? f.t("in.chart") : f.t(`in.m.${measure}`)}>
      {measures.length > 1 && <SegmentedControl label={f.t("in.chart")} value={measure} options={measures.map((m) => ({ value: m, label: f.t(`in.m.${m}`) }))} onChange={onChoose} />}
      <PeriodChart measure={measure} area={area} />
    </Section>
  );
}
