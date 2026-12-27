import { addDays, convertGlucose, dailyMeans, GLUCOSE_MGDL_PER_MMOLL, GLUCOSE_MOMENTS, GLUCOSE_UNITS, HEALTH_KINDS, labSeries, type GlucoseMeasure, type GlucoseUnit, type HealthKind, type HealthMeasure, type IsoDate, type LabPanel, type PressureMeasure } from "@sinew/domain";
import { Button, buttonClassName, Callout, Card, Chevron, EmptyState, ErrorState, Facts, LineChart, List, ListItem, Metric, PageHeader, ProvenanceBadge, Section, SegmentedControl, Skeleton, Snackbar, type LineSeries } from "@sinew/ui";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { formatShortDay, todayIso } from "../checkin/format";
import { deleteHealth, HEALTH_PATH, saveHealth, useHealth } from "./data";
import { useHealthFormat, type HealthFormat } from "./format";
import { HealthSheet } from "./HealthSheet";
import styles from "./Health.module.css";

const PERIODS = ["90", "365", "all"] as const;
type Period = (typeof PERIODS)[number];
const FIRST_ROWS = 10;

const isKind = <K extends HealthKind>(kind: K) => (m: HealthMeasure): m is Extract<HealthMeasure, { readonly kind: K }> => m.kind === kind;

interface Notice {
  readonly text: string;
  readonly undo?: HealthMeasure;
}

/**
 * `/progress/health` — blood pressure, glucose and blood tests typed by the person: the latest number, the trend and the list.
 * `?view=` is the kind, `?days=` the period of the chart, `?unit=` the unit of the glucose chart, `?test=` the blood test drawn;
 * `?sheet=add` opens the form and `?edit=<id>` the same form on a measure. No threshold of ours anywhere on the screen.
 */
export function Health() {
  return <WithRuntime>{(runtime) => <Screen runtime={runtime} />}</WithRuntime>;
}

function Screen({ runtime }: { readonly runtime: AppRuntime }) {
  const f = useHealthFormat();
  const { t } = f;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [notice, setNotice] = useState<Notice | null>(null);
  const state = useHealth(runtime);
  const ctx = runtime.data.ctx;
  const today = todayIso(ctx.now());
  const view = HEALTH_KINDS.find((k) => k === params.get("view")) ?? "pressure";
  const period = PERIODS.find((p) => p === params.get("days")) ?? "365";

  /** The address with some choices changed; the sheet is never carried along. */
  const address = (changes: Readonly<Record<string, string>>): URLSearchParams => {
    const next = new URLSearchParams(params);
    next.delete("sheet");
    next.delete("edit");
    next.set("view", view);
    for (const [key, value] of Object.entries(changes)) next.set(key, value);
    return next;
  };
  const href = (changes: Readonly<Record<string, string>>): string => `${HEALTH_PATH}?${address(changes).toString()}`;
  const set = (key: string, value: string): void => setParams(address({ [key]: value }), { replace: true });

  const header = (
    <PageHeader
      back={<BackLink to="/progress">{t("hm.back")}</BackLink>}
      title={t("hm.title")}
      subtitle={t("hm.lead")}
      action={
        <Link className={buttonClassName("filled")} to={href({ sheet: "add" })}>
          {t("hm.add")}
        </Link>
      }
    />
  );
  if (state.status !== "ready")
    return (
      <>
        {header}
        {state.status === "failed" ? <ErrorState retry title={t("hm.failed")}>{t("hm.failedBody")}</ErrorState> : <Skeleton height="12rem" />}
      </>
    );

  const { measures } = state;
  const from: IsoDate | null = period === "all" ? null : addDays(today, -(Number(period) - 1));
  const area: AreaProps = { f, from, href };
  const editing = measures.find((m) => m.id === params.get("edit"));
  const close = (): void => void navigate(href({}), { replace: true });

  const remove = async (measure: HealthMeasure): Promise<void> => {
    const gone = await deleteHealth(ctx, measure.id);
    close();
    setNotice(gone ? { text: t("hm.deleted"), undo: measure } : { text: t("hm.writeFailed") });
  };
  const undo = async (measure: HealthMeasure): Promise<void> => {
    const back = await saveHealth(ctx, measure);
    setNotice({ text: t(back.ok ? "hm.undone" : "hm.writeFailed") });
  };

  const periodChoice = (
    <SegmentedControl label={t("hm.period")} layout="row" value={period} options={PERIODS.map((p) => ({ value: p, label: t(`hm.period.${p}`) }))} onChange={(p: Period) => set("days", p)} />
  );
  const shown = measures.filter(isKind(view));

  return (
    <>
      {header}
      <SegmentedControl label={t("hm.view")} layout="row" value={view} options={HEALTH_KINDS.map((k) => ({ value: k, label: t(`hm.view.${k}`) }))} onChange={(k) => set("view", k)} />
      {state.unreadable > 0 && <p className={styles["small"]}>{f.tf("hm.unreadable", { count: state.unreadable })}</p>}
      {shown.length === 0 ? (
        <div className={styles["column"]}>
          <EmptyState title={t(`hm.empty.${view}`)}>{t(`hm.empty.${view}Body`)}</EmptyState>
          <Notes f={f} />
        </div>
      ) : view === "pressure" ? (
        <Pressure {...area} measures={measures.filter(isKind("pressure"))} periodChoice={periodChoice} />
      ) : view === "glucose" ? (
        <Glucose {...area} measures={measures.filter(isKind("glucose"))} periodChoice={periodChoice} wanted={GLUCOSE_UNITS.find((u) => u === params.get("unit"))} onUnit={(u) => set("unit", u)} />
      ) : (
        <Labs {...area} panels={measures.filter(isKind("labs"))} periodChoice={periodChoice} wanted={params.get("test")} />
      )}
      {(editing !== undefined || params.get("sheet") === "add") && (
        <HealthSheet
          key={editing?.id ?? view}
          ctx={ctx}
          today={today}
          kind={editing?.kind ?? view}
          editing={editing ?? null}
          measures={measures}
          onClose={close}
          onSaved={() => {
            close();
            setNotice({ text: t("hm.saved") });
          }}
          onDelete={(m) => void remove(m)}
        />
      )}
      {notice !== null && (
        <Snackbar
          action={
            notice.undo === undefined ? (
              <Button variant="text" onClick={() => setNotice(null)}>
                {t("hm.close")}
              </Button>
            ) : (
              <Button variant="text" onClick={() => notice.undo !== undefined && void undo(notice.undo)}>
                {t("hm.undo")}
              </Button>
            )
          }
        >
          {notice.text}
        </Snackbar>
      )}
    </>
  );
}

/** What the numbers are not, and the door to the reminder: right under the latest measure, before the long list. */
function Notes({ f }: { readonly f: HealthFormat }) {
  return (
    <>
      <Callout>{f.t("hm.disclaimer")}</Callout>
      <List label={f.t("hm.reminder")}>
        <ListItem title={<Link to="/meals/reminders">{f.t("hm.reminder")}</Link>} action={<Chevron />} />
      </List>
    </>
  );
}

interface AreaProps {
  readonly f: HealthFormat;
  /** First day of the chart; `null` for everything. */
  readonly from: IsoDate | null;
  readonly href: (changes: Readonly<Record<string, string>>) => string;
}

const inPeriod = (from: IsoDate | null) => (m: { readonly day: IsoDate }): boolean => from === null || m.day >= from;
const daysOf = (items: readonly { readonly day: IsoDate }[]): number => new Set(items.map((m) => m.day)).size;

/** The chart with its period, or one line saying why there is none yet. `all` and `drawn` are the measures behind it, whole and in the period. */
function Trend({ f, label, series, all, drawn, digits, periodChoice, children }: { readonly f: HealthFormat; readonly label: string; readonly series: readonly LineSeries[]; readonly all: readonly { readonly day: IsoDate }[]; readonly drawn: readonly { readonly day: IsoDate }[]; readonly digits: number; readonly periodChoice: ReactNode; readonly children?: ReactNode }) {
  const { t } = f;
  // Days of different years need the year on the axis and in the table.
  const oneYear = new Set(drawn.map((m) => m.day.slice(0, 4))).size === 1;
  if (daysOf(all) < 2) return <p className={styles["small"]}>{t("hm.chart.one")}</p>;
  return (
    <>
      {periodChoice}
      {daysOf(drawn) < 2 ? (
        <p className={styles["small"]}>{t("hm.chart.noneInPeriod")}</p>
      ) : (
        <LineChart
          label={label}
          xHeader={t("hm.chart.day")}
          missingLabel={t("hm.chart.missing")}
          emptyLabel={t("hm.chart.empty")}
          loadingLabel={t("hm.chart.loading")}
          tableLabel={t("hm.chart.table")}
          hintLabel={t("hm.chart.hint")}
          formatX={(iso) => (oneYear ? formatShortDay(iso as IsoDate, f.locale) : f.day(iso))}
          formatY={(v) => f.num(v, digits)}
          series={series}
        />
      )}
      {children}
    </>
  );
}

/** The measures of one kind, newest first: ten at a time. */
function Rows<T extends HealthMeasure>({ f, title, items, row }: { readonly f: HealthFormat; readonly title: string; readonly items: readonly T[]; readonly row: (item: T) => ReactNode }) {
  const [count, setCount] = useState(FIRST_ROWS);
  return (
    <Section title={title} meta={String(items.length)}>
      <List label={title}>{items.slice(0, count).map(row)}</List>
      {items.length > count && (
        <div>
          <Button variant="tonal" onClick={() => setCount(count + FIRST_ROWS)}>
            {f.tf("hm.more", { count: Math.min(FIRST_ROWS, items.length - count) })}
          </Button>
        </div>
      )}
    </Section>
  );
}

function Measured({ f, children }: { readonly f: HealthFormat; readonly children: string }) {
  return (
    <>
      <ProvenanceBadge provenance="measured" label={f.t("hm.measured")} /> {children}
    </>
  );
}

/** Each number against the range the person wrote, in words; a number without a range says nothing. */
function placeOf(m: PressureMeasure, f: HealthFormat): string {
  return [
    m.systolicRange === undefined ? "" : `${f.t("hm.systolic")}: ${f.place(m.systolic, m.systolicRange)}`,
    m.diastolicRange === undefined ? "" : `${f.t("hm.diastolic")}: ${f.place(m.diastolic, m.diastolicRange)}`,
  ]
    .filter((x) => x !== "")
    .join(" · ");
}

function Pressure({ f, from, href, measures, periodChoice }: AreaProps & { readonly measures: readonly PressureMeasure[]; readonly periodChoice: ReactNode }) {
  const { t } = f;
  const last = measures[0];
  const drawn = useMemo(() => measures.filter(inPeriod(from)), [measures, from]);
  if (last === undefined) return null;
  const line = (id: "systolic" | "diastolic"): LineSeries => ({ id, label: t(`hm.${id}`), connectGaps: true, points: dailyMeans(drawn.map((m) => ({ day: m.day, value: m[id] }))).map((p) => ({ x: p.day, y: p.value })) });
  const figure = (m: PressureMeasure): string => `${f.typed(m.systolic)}/${f.typed(m.diastolic)}`;
  return (
    <div className={styles["layout"]}>
      <div className={styles["column"]}>
      <Card>
        <Metric size="display" label={t("hm.last")} value={figure(last)} unit={t("hm.mmhg")} note={<Measured f={f}>{f.when(last)}</Measured>} />
        {(last.systolicRange !== undefined || last.diastolicRange !== undefined) && (
          <p className={styles["small"]}>{placeOf(last, f)}</p>
        )}
        {last.pulse !== undefined && <Facts items={[{ label: t("hm.pulse"), value: f.tf("hm.bpm", { value: f.typed(last.pulse) }) }]} />}
        <Trend f={f} label={t("hm.chart.pressure")} series={[line("systolic"), line("diastolic")]} all={measures} drawn={drawn} digits={0} periodChoice={periodChoice}>
          {drawn.length > daysOf(drawn) && <p className={styles["small"]}>{t("hm.chart.mean")}</p>}
        </Trend>
      </Card>
      <Notes f={f} />
      </div>
      <Rows
        f={f}
        title={t("hm.list.pressure")}
        items={measures}
        row={(m) => (
          <ListItem
            key={m.id}
            title={<Link to={href({ edit: m.id })}>{f.when(m)}</Link>}
            {...(m.note === undefined && m.systolicRange === undefined && m.diastolicRange === undefined ? {} : { description: [placeOf(m, f), m.note].filter((x) => x !== "" && x !== undefined).join(" · ") })}
            value={figure(m)}
            {...(m.pulse === undefined ? {} : { valueNote: f.tf("hm.bpm", { value: f.typed(m.pulse) }) })}
            action={<Chevron />}
          />
        )}
      />
    </div>
  );
}

function Glucose({ f, from, href, measures, periodChoice, wanted, onUnit }: AreaProps & { readonly measures: readonly GlucoseMeasure[]; readonly periodChoice: ReactNode; readonly wanted: GlucoseUnit | undefined; readonly onUnit: (unit: GlucoseUnit) => void }) {
  const { t } = f;
  const last = measures[0];
  const drawn = useMemo(() => measures.filter(inPeriod(from)), [measures, from]);
  if (last === undefined) return null;
  const unit = wanted ?? last.unit;
  const series = GLUCOSE_MOMENTS.flatMap((moment): LineSeries[] => {
    const means = dailyMeans(drawn.filter((m) => m.moment === moment).map((m) => ({ day: m.day, value: convertGlucose(m.value, m.unit, unit) })));
    return means.length === 0 ? [] : [{ id: moment, label: t(`hm.moment.${moment}`), connectGaps: true, points: means.map((p) => ({ x: p.day, y: p.value })) }];
  });
  const averaged = drawn.length > new Set(drawn.map((m) => `${m.day} ${m.moment}`)).size;
  return (
    <div className={styles["layout"]}>
      <div className={styles["column"]}>
      <Card>
        <Metric size="display" label={t("hm.last")} value={f.typed(last.value)} unit={last.unit} note={<Measured f={f}>{`${f.when(last)} · ${t(`hm.moment.${last.moment}`)}`}</Measured>} />
        <p className={styles["small"]}>{f.place(last.value, last.range)}</p>
        <Trend f={f} label={f.tf("hm.chart.glucose", { unit })} series={series} all={measures} drawn={drawn} digits={unit === "mg/dL" ? 0 : 1} periodChoice={periodChoice}>
          <SegmentedControl label={t("hm.unit")} value={unit} options={GLUCOSE_UNITS.map((u) => ({ value: u, label: u }))} onChange={onUnit} />
          {averaged && <p className={styles["small"]}>{t("hm.chart.mean")}</p>}
          {drawn.some((m) => m.unit !== unit) && <p className={styles["small"]}>{f.tf("hm.converted", { factor: f.num(GLUCOSE_MGDL_PER_MMOLL, 3) })}</p>}
        </Trend>
      </Card>
      <Notes f={f} />
      </div>
      <Rows
        f={f}
        title={t("hm.list.glucose")}
        items={measures}
        row={(m) => (
          <ListItem
            key={m.id}
            title={<Link to={href({ edit: m.id })}>{f.when(m)}</Link>}
            description={[t(`hm.moment.${m.moment}`), ...(m.range === undefined ? [] : [f.place(m.value, m.range)]), ...(m.note === undefined ? [] : [m.note])].join(" · ")}
            value={f.typed(m.value)}
            valueNote={m.unit}
            action={<Chevron />}
          />
        )}
      />
    </div>
  );
}

function Labs({ f, from, href, panels, periodChoice, wanted }: AreaProps & { readonly panels: readonly LabPanel[]; readonly periodChoice: ReactNode; readonly wanted: string | null }) {
  const { t, tf } = f;
  const tests = useMemo(() => labSeries(panels), [panels]);
  // Without a choice in the address: the first test that already has a trend, or the first one.
  const chosen = tests.find((s) => s.key === wanted) ?? tests.find((s) => daysOf(s.points) > 1) ?? tests[0];
  const last = chosen?.points[chosen.points.length - 1];
  if (chosen === undefined || last === undefined) return null;
  const drawn = chosen.points.filter(inPeriod(from));
  const limit = (id: "low" | "high"): LineSeries[] => {
    const points = drawn.flatMap((p) => (p.result.range?.[id] === undefined ? [] : [{ x: p.day, y: p.result.range[id] }]));
    return points.length === 0 ? [] : [{ id, label: t(`hm.series.${id}`), connectGaps: true, points }];
  };
  const values: LineSeries = { id: "value", label: chosen.name, connectGaps: true, points: dailyMeans(drawn.map((p) => ({ day: p.day, value: p.result.value }))).map((p) => ({ x: p.day, y: p.value })) };
  const largest = Math.max(...drawn.map((p) => Math.abs(p.result.value)));
  return (
    <div className={styles["layout"]}>
      <div className={styles["column"]}>
      <Card>
        <Metric size="display" label={chosen.name} value={f.result({ ...last.result, unit: "" })} {...(last.result.unit === "" ? {} : { unit: last.result.unit })} note={<Measured f={f}>{f.day(last.day)}</Measured>} />
        <p className={styles["small"]}>{f.place(last.result.value, last.result.range, last.result.bound)}</p>
        <Trend
          f={f}
          label={tf("hm.chart.labs", { name: chosen.name, unit: chosen.unit === "" ? "" : tf("hm.chart.unit", { unit: chosen.unit }) })}
          series={[values, ...limit("low"), ...limit("high")]}
          all={chosen.points}
          drawn={drawn}
          digits={largest >= 100 ? 0 : largest >= 10 ? 1 : 2}
          periodChoice={periodChoice}
        >
          {drawn.length > daysOf(drawn) && <p className={styles["small"]}>{t("hm.chart.mean")}</p>}
          {drawn.some((p) => p.result.bound !== undefined) && <p className={styles["small"]}>{t("hm.chart.bound")}</p>}
        </Trend>
      </Card>
      <Notes f={f} />
      </div>
      <div className={styles["column"]}>
        {tests.length > 1 && <Section title={t("hm.tests")} meta={String(tests.length)} description={t("hm.testsNote")}>
          <List label={t("hm.tests")}>
            {tests.map((s) => {
              const p = s.points[s.points.length - 1];
              if (p === undefined) return null;
              // The test in the chart is marked, and its number is not said twice.
              if (s.key === chosen.key)
                return (
                  <ListItem
                    key={s.key}
                    title={
                      <Link to={href({ test: s.key })} replace aria-current="true">
                        {s.name}
                      </Link>
                    }
                    description={f.day(p.day)}
                    value={t("hm.inChart")}
                    {...(s.unit === "" ? {} : { valueNote: s.unit })}
                  />
                );
              return (
                <ListItem
                  key={s.key}
                  title={
                    <Link to={href({ test: s.key })} replace>
                      {s.name}
                    </Link>
                  }
                  description={`${f.day(p.day)} · ${f.place(p.result.value, p.result.range, p.result.bound)}`}
                  value={f.result({ ...p.result, unit: "" })}
                  {...(s.unit === "" ? {} : { valueNote: s.unit })}
                />
              );
            })}
          </List>
        </Section>}
        <Rows
          f={f}
          title={t("hm.list.labs")}
          items={panels}
          row={(m) => (
            <ListItem
              key={m.id}
              title={<Link to={href({ edit: m.id })}>{f.when(m)}</Link>}
              description={[m.results.length === 1 ? t("hm.results.one") : tf("hm.results.other", { count: m.results.length }), ...(m.attachment === undefined ? [] : [t("hm.hasAttachment")]), ...(m.note === undefined ? [] : [m.note])].join(" · ")}
              action={<Chevron />}
            />
          )}
        />
      </div>
    </div>
  );
}
