import { convertGlucose, type Food, type GlucoseUnit } from "@sinew/domain";
import {
  BarChart,
  Callout,
  Card,
  Disclosure,
  Facts,
  Metric,
  ProvenanceBadge,
  QuietRow,
  SegmentedControl,
} from "@sinew/ui";
import { useState } from "react";
import { Link } from "react-router";
import type { Fmt } from "./format";
import type {
  Body,
  Habits,
  Health,
  Nutrition,
  Spending,
  Training,
  WeekReport,
  WellnessMean,
} from "./report";
import styles from "./Report.module.css";
import { dateTimeFormat } from "../../i18n/intl";

/** Nothing of the body was recorded in the week (weight, sleep, resting heart rate, HRV, soreness or water). */
const bodyEmpty = (body: Body): boolean =>
  body.weightMean === null &&
  body.sleepMinutes === null &&
  body.restingHeartRate === null &&
  body.hrv.length === 0 &&
  body.doms === null &&
  body.waterMl === null;

/** A part of the week with nothing to show yet: what is missing and the one place that fills it (a row of the «Still empty» list, never an empty card). */
export interface Gap {
  readonly heading: string;
  readonly title: string;
  readonly body: string;
  readonly to: string;
}

/** The parts of the week that have no data, in the order of the cards. Errors are not gaps: their card says what failed. */
export function reportGaps(report: WeekReport, f: Fmt): readonly Gap[] {
  const { t } = f;
  const gaps: Gap[] = [];
  const { nutrition, training, body, spending } = report;
  if (nutrition.status === "future")
    gaps.push({
      heading: t("report.nutrition"),
      title: t("report.futureTitle"),
      body: t("report.futureBody"),
      to: "/meals",
    });
  else if (nutrition.status !== "error" && nutrition.loggedDays === 0)
    gaps.push({
      heading: t("report.nutrition"),
      title: t("report.nutrition.empty"),
      body: t("report.nutrition.emptyBody"),
      to: "/meals",
    });
  if (training.done === 0) {
    const planned =
      training.planned > 0
        ? `${f.tf("report.training.plannedNote", { count: training.planned })}. `
        : "";
    gaps.push({
      heading: t("report.training"),
      title: t("report.training.empty"),
      body: `${planned}${training.missed.length > 0 ? `${f.tf("report.training.missedNote", { count: training.missed.length })}. ` : ""}${t("report.training.emptyBody")}`,
      to: "/workout",
    });
  }
  if (bodyEmpty(body))
    gaps.push({
      heading: t("report.body"),
      title: t("report.body.empty"),
      body: t("report.body.emptyBody"),
      to: "/checkin",
    });
  if (spending.status !== "error" && spending.purchases === 0)
    gaps.push({
      heading: t("report.spending"),
      title: t("report.spending.empty"),
      body: t("report.spending.emptyBody"),
      to: "/shopping",
    });
  return gaps;
}

/** The energy eaten on each day of the week against the goal: a bar chart with its table, a missing day drawn as a dash (never a zero). */
export function EnergyChart({
  nutrition,
  f,
}: {
  readonly nutrition: Extract<Nutrition, { status: "ready" }>;
  readonly f: Fmt;
}) {
  const { t, num } = f;
  const limit = nutrition.rows.find((r) => r.key === "kcal")?.limit ?? null;
  const goal = limit?.max ?? limit?.min ?? null;
  return (
    <BarChart
      status="ready"
      loadingLabel={t("report.chart.loading")}
      emptyLabel={t("report.chart.empty")}
      tableLabel={t("report.chart.table")}
      hintLabel={t("report.chart.hint")}
      label={t("report.chart.label")}
      headers={{
        category: t("report.chart.day"),
        value: t("report.chart.value"),
      }}
      missingLabel={t("report.missing")}
      formatValue={(value) => num(value, 0)}
      bars={nutrition.days.map((day) => ({
        label: f.weekday(day.day),
        value: day.future ? null : day.kcal,
      }))}
      {...(goal === null
        ? {}
        : { reference: { value: goal, label: t("report.chart.goal") } })}
    />
  );
}

export function NutritionCard({
  nutrition,
  foods,
  f,
}: {
  readonly nutrition: Nutrition;
  readonly foods: ReadonlyMap<string, Food>;
  readonly f: Fmt;
}) {
  const { t, tf, num } = f;
  const heading = t("report.nutrition");
  if (nutrition.status === "future") return null;
  if (nutrition.status === "error")
    return (
      <Card>
        <h2 className={styles["heading"]}>{heading}</h2>
        <Callout flat title={t("report.nutrition.error")}>
          {t("report.nutrition.errorBody")}
        </Callout>
      </Card>
    );
  if (nutrition.loggedDays === 0) return null;

  const kcal = nutrition.rows.find((r) => r.key === "kcal");
  const limit = kcal?.limit ?? null;
  const limitText =
    limit === null
      ? t("report.nutrition.noLimit")
      : limit.min !== undefined && limit.max !== undefined
        ? tf("report.nutrition.limitRange", {
            min: num(limit.min, 0),
            max: num(limit.max, 0),
          })
        : limit.max !== undefined
          ? tf("report.nutrition.limitMax", { value: num(limit.max, 0) })
          : tf("report.nutrition.limitMin", { value: num(limit.min ?? 0, 0) });
  const macro = (
    key: "protein" | "carbs" | "fat",
    label:
      | "report.nutrition.protein"
      | "report.nutrition.carbs"
      | "report.nutrition.fat",
  ) => {
    const row = nutrition.rows.find((r) => r.key === key);
    const value =
      row?.perDay == null
        ? t("report.missing")
        : tf("report.nutrition.gramsDay", { value: num(row.perDay, 0) });
    return {
      label: t(label),
      value: row?.perDay != null && !row.reliable ? `${value} *` : value,
      ...(row?.limit == null
        ? {}
        : {
            note: tf("report.nutrition.limitG", { limit: f.bound(row.limit) }),
          }),
    };
  };
  const incomplete = nutrition.rows.some(
    (r) => r.perDay !== null && !r.reliable,
  );

  return (
    <Card>
      <h2 className={styles["heading"]}>{heading}</h2>
      <Metric
        size="display"
        label={t("report.nutrition.avg")}
        value={kcal?.perDay == null ? null : num(kcal.perDay, 0)}
        unit={t("report.nutrition.perDay")}
        missing={t("report.missing")}
        note={
          <>
            {limitText} ·{" "}
            {tf("report.nutrition.coverage", {
              value: num((kcal?.coverage ?? 0) * 100, 0),
            })}
          </>
        }
      />
      <Facts
        layout="grid"
        items={[
          macro("protein", "report.nutrition.protein"),
          macro("carbs", "report.nutrition.carbs"),
          macro("fat", "report.nutrition.fat"),
          {
            label: t("report.nutrition.logged"),
            value: tf("report.of", {
              count: nutrition.loggedDays,
              total: nutrition.elapsedDays,
            }),
          },
          ...(nutrition.skippedDays > 0
            ? [
                {
                  label: t("report.nutrition.skipped"),
                  value: nutrition.skippedDays,
                },
              ]
            : []),
          ...(nutrition.missedDays > 0
            ? [
                {
                  label: t("report.nutrition.missed"),
                  value: nutrition.missedDays,
                },
              ]
            : []),
          {
            label: t("report.nutrition.offPlan"),
            value: tf("report.nutrition.offPlanValue", {
              off: nutrition.offPlanEntries,
              all: nutrition.entries,
            }),
          },
        ]}
      />
      <EnergyChart nutrition={nutrition} f={f} />
      <Facts
        layout="grid"
        items={[
          ...(nutrition.daysInLimit === null
            ? []
            : [
                {
                  label: t("report.chart.inLimit"),
                  value: tf("report.of", {
                    count: nutrition.daysInLimit.count,
                    total: nutrition.daysInLimit.of,
                  }),
                },
              ]),
          {
            label: t("report.chart.vsPrev"),
            value:
              nutrition.kcalChange === null
                ? t("report.chart.noPrev")
                : `${signedNum(nutrition.kcalChange, f, 0)} kcal`,
          },
        ]}
      />
      {incomplete && (
        <p className={styles["small"]}>* {t("report.nutrition.incomplete")}</p>
      )}
      <p className={styles["small"]}>{t("report.nutrition.offPlanNote")}</p>
      {nutrition.topFoods.length > 0 && (
        <Disclosure title={t("report.nutrition.top")}>
          <Facts
            items={nutrition.topFoods.map((top) => ({
              label:
                foods.get(top.foodId)?.name ?? t("report.nutrition.topUnknown"),
              value: tf("report.nutrition.topDays", { count: top.days }),
            }))}
          />
        </Disclosure>
      )}
    </Card>
  );
}

const signedNum = (value: number, f: Fmt, digits: number): string =>
  `${value > 0 ? "+" : value < 0 ? "−" : ""}${f.num(Math.abs(value), digits)}`;

const signedDuration = (seconds: number, f: Fmt): string =>
  `${seconds > 0 ? "+" : seconds < 0 ? "−" : ""}${f.duration(Math.abs(seconds))}`;

export function TrainingCard({
  training,
  f,
}: {
  readonly training: Training;
  readonly f: Fmt;
}) {
  const { t, tf, num } = f;
  if (training.done === 0) return null;
  return (
    <Card>
      <h2 className={styles["heading"]}>{t("report.training")}</h2>
      <Metric
        size="display"
        label={t("report.training.done")}
        value={String(training.done)}
        note={
          training.planned > 0
            ? tf("report.training.plannedNote", { count: training.planned })
            : t("report.training.noPlan")
        }
      />
      <Facts
        layout="grid"
        items={[
          {
            label: t("report.training.time"),
            value:
              training.seconds === null
                ? t("report.missing")
                : f.duration(training.seconds),
          },
          {
            label: t("report.training.distance"),
            value:
              training.meters === null
                ? t("report.missing")
                : `${num(training.meters / 1000, 1)} km`,
          },
          {
            label: t("report.training.volume"),
            value:
              training.volumeKg === null
                ? t("report.missing")
                : `${num(training.volumeKg, 0)} kg`,
          },
          {
            label: t("report.training.records"),
            value: training.recordsBeaten,
          },
        ]}
      />
      {training.previous !== null && (
        <Facts
          items={[
            {
              label: t("report.training.vsPrev"),
              value: tf("report.training.vsPrevValue", {
                sessions: signedNum(training.done - training.previous.sessions, f, 0),
                time: signedDuration((training.seconds ?? 0) - training.previous.seconds, f),
              }),
            },
          ]}
        />
      )}
      {training.missed.length > 0 && (
        <Disclosure
          title={`${t("report.training.missed")} (${training.missed.length})`}
        >
          <Facts
            items={training.missed.map((m) => ({
              label: f.day(m.day),
              value: m.title,
            }))}
          />
        </Disclosure>
      )}
      {training.uncountedSets > 0 && (
        <p className={styles["small"]}>
          {tf("report.training.volumeNote", { count: training.uncountedSets })}
        </p>
      )}
    </Card>
  );
}

function wellnessValue(
  mean: WellnessMean | null,
  f: Fmt,
  text: (value: number) => string,
) {
  if (mean === null) return f.t("report.missing");
  return (
    <>
      {text(mean.mean)}{" "}
      <ProvenanceBadge
        provenance={mean.provenance === "measured" ? "measured" : "estimated"}
        label={f.t(
          mean.provenance === "measured"
            ? "report.p.measured"
            : "report.p.user",
        )}
      />
    </>
  );
}

export function BodyCard({
  body,
  f,
}: {
  readonly body: Body;
  readonly f: Fmt;
}) {
  const { t, tf, num } = f;
  if (bodyEmpty(body)) return null;
  return (
    <Card>
      <h2 className={styles["heading"]}>{t("report.body")}</h2>
      {body.weightMean !== null && (
        <Metric
          size="display"
          label={t("report.body.weight")}
          value={num(body.weightMean, 1)}
          unit="kg"
          {...(body.weightChange === null
            ? {}
            : {
                trend: tf("report.body.change", {
                  value: `${body.weightChange > 0 ? "+" : body.weightChange < 0 ? "−" : ""}${num(Math.abs(body.weightChange), 1)}`,
                }),
              })}
          note={
            <ProvenanceBadge
              provenance="derived"
              label={t("report.p.derived")}
            />
          }
        />
      )}
      <Facts
        layout="grid"
        items={[
          ...(body.weightMean === null
            ? []
            : [
                { label: t("report.body.weighIns"), value: body.weightSamples },
              ]),
          {
            label: t("report.body.sleep"),
            value: wellnessValue(body.sleepMinutes, f, (v) => f.minutes(v)),
          },
          {
            label: t("report.body.hr"),
            value: wellnessValue(body.restingHeartRate, f, (v) =>
              tf("report.body.bpm", { value: num(v, 0) }),
            ),
          },
        ]}
      />
      {(body.hrv.length > 0 || body.doms !== null || body.waterMl !== null) && (
        <Disclosure title={t("report.body.more")}>
          <Facts
            items={[
              ...body.hrv.map((row) => ({
                label: t(`report.body.hrv.${row.method}`),
                value: (
                  <>
                    {tf("report.body.hrvValue", { value: num(row.mean, 1) })}{" "}
                    <ProvenanceBadge
                      provenance={row.derived ? "derived" : row.provenance === "measured" ? "measured" : "estimated"}
                      label={t(row.derived ? "report.p.derived" : row.provenance === "measured" ? "report.p.measured" : "report.p.user")}
                    />
                  </>
                ),
                note: tf("report.body.days", { count: row.days }),
              })),
              ...(body.doms === null
                ? []
                : [{ label: t("report.body.doms"), value: num(body.doms.mean, 1), note: tf("report.body.days", { count: body.doms.days }) }]),
              ...(body.waterMl === null
                ? []
                : [{ label: t("report.body.water"), value: tf("report.body.waterValue", { value: num(body.waterMl.mean, 0) }), note: tf("report.body.days", { count: body.waterMl.days }) }]),
            ]}
          />
        </Disclosure>
      )}
    </Card>
  );
}

/** What was measured in the week, as typed: no mean, no comparison, no verdict. */
export function HealthCard({
  health,
  f,
}: {
  readonly health: Health;
  readonly f: Fmt;
}) {
  const { t, tf, num } = f;
  const count = (n: number): string =>
    n === 1
      ? t("report.health.count.one")
      : tf("report.health.count.other", { count: n });
  const { pressure, glucose, labs } = health;
  // The unit the glucose is shown in: as typed, or converted for reading (SNW-4006); nothing stored changes.
  const [unit, setUnit] = useState<"typed" | GlucoseUnit>("typed");
  const shown = glucose === null ? null : unit === "typed" ? { value: glucose.last.value, unit: glucose.last.unit } : { value: convertGlucose(glucose.last.value, glucose.last.unit, unit), unit };
  return (
    <Card>
      <h2 className={styles["heading"]}>{t("report.health")}</h2>
      {glucose !== null && (
        <SegmentedControl
          label={t("report.health.unit")}
          options={[
            { value: "typed", label: t("report.health.unit.typed") },
            { value: "mg/dL", label: "mg/dL" },
            { value: "mmol/L", label: "mmol/L" },
          ]}
          value={unit}
          onChange={setUnit}
        />
      )}
      <Facts
        items={[
          ...(pressure === null
            ? []
            : [
                {
                  label: t("report.health.pressure"),
                  value: `${num(pressure.last.systolic, 1)}/${num(pressure.last.diastolic, 1)} mmHg`,
                  note: `${f.day(pressure.last.day)} · ${count(pressure.count)}`,
                },
              ]),
          ...(glucose === null
            ? []
            : [
                {
                  label: t("report.health.glucose"),
                  value: shown === null ? "" : `${num(shown.value, unit === "typed" || shown.unit === "mmol/L" ? 2 : 0)} ${shown.unit}`,
                  note: `${f.day(glucose.last.day)} · ${count(glucose.count)}`,
                },
              ]),
          ...(labs === null
            ? []
            : [
                {
                  label: t("report.health.labs"),
                  value:
                    labs.results === 1
                      ? t("report.health.results.one")
                      : tf("report.health.results.other", {
                          count: labs.results,
                        }),
                },
              ]),
        ]}
      />
      <QuietRow>
        <Link to="/progress/health">{t("report.health.open")}</Link>
      </QuietRow>
    </Card>
  );
}

export function SpendingCard({
  spending,
  f,
}: {
  readonly spending: Spending;
  readonly f: Fmt;
}) {
  const { t, tf } = f;
  if (spending.status === "error")
    return (
      <Card>
        <h2 className={styles["heading"]}>{t("report.spending")}</h2>
        <Callout flat title={t("report.spending.error")}>
          {t("report.spending.errorBody")}
        </Callout>
      </Card>
    );
  if (spending.purchases === 0) return null;
  return (
    <Card>
      <h2 className={styles["heading"]}>{t("report.spending")}</h2>
      <Metric
        size="display"
        label={t("report.spending.spent")}
        value={spending.total === null ? null : f.money(spending.total)}
        missing={t("report.missing")}
        note={`${t("report.spending.purchases")}: ${spending.purchases}`}
      />
      {spending.byAisle.length > 0 && (
        <Disclosure title={t("report.spending.breakdown")}>
          <p className={styles["small"]}>{t("report.spending.byAisle")}</p>
          <Facts
            items={spending.byAisle.map((row) => ({
              label: t(row.aisle === null ? "report.aisle.none" : `report.aisle.${row.aisle}`),
              value: f.money(row.spent),
            }))}
          />
          <p className={styles["small"]}>{t("report.spending.byFood")}</p>
          <Facts
            items={spending.byFood.slice(0, 5).map((row) => ({
              label: row.name,
              value: f.money(row.spent),
            }))}
          />
          <p className={styles["small"]}>{t("report.spending.breakdownNote")}</p>
        </Disclosure>
      )}
      {spending.unpriced > 0 && (
        <Callout flat>
          {tf(
            spending.total === null
              ? "report.spending.missingAll"
              : "report.spending.missing",
            { count: spending.unpriced },
          )}
        </Callout>
      )}
    </Card>
  );
}

const ROWS = [
  { key: "checkin", label: "report.habits.checkin" },
  { key: "meals", label: "report.habits.meals" },
  { key: "workout", label: "report.habits.workout" },
] as const;

/** One mark per day and per habit. The glyph differs by shape as well as by tone, and each row reads as a sentence for screen readers. */
/** The mark of a habit day as a SHAPE (filled circle, ring, dash, dot), never a font character; hidden from assistive technology (the row carries the words). */
function HabitMark({ state }: { readonly state: "done" | "none" | "skipped" | "future" }) {
  return (
    <svg
      className={styles["markGlyph"]}
      viewBox="0 0 12 12"
      aria-hidden="true"
      focusable="false"
      strokeWidth={1.5}
      strokeLinecap="round"
    >
      {state === "done" && <circle cx="6" cy="6" r="5" fill="currentColor" stroke="none" />}
      {state === "none" && <circle cx="6" cy="6" r="4.25" fill="none" stroke="currentColor" />}
      {state === "skipped" && <path d="M2.5 6h7" fill="none" stroke="currentColor" />}
      {state === "future" && <circle cx="6" cy="6" r="1" fill="currentColor" stroke="none" />}
    </svg>
  );
}

export function HabitsCard({
  habits,
  f,
}: {
  readonly habits: Habits;
  readonly f: Fmt;
}) {
  const { t, tf } = f;
  const weekday = (day: string): string =>
    dateTimeFormat(f.locale, { weekday: "short", timeZone: "UTC" }).format(
      new Date(`${day}T00:00:00Z`),
    );
  const state = (
    d: Habits["days"][number],
    key: (typeof ROWS)[number]["key"],
  ): "done" | "none" | "skipped" | "future" => {
    if (d[key]) return "done";
    if (d.future) return "future";
    return key === "meals" && d.skipped ? "skipped" : "none";
  };
  const word = {
    done: t("report.habits.done"),
    none: t("report.habits.none"),
    skipped: t("report.habits.skipped"),
    future: t("report.habits.future"),
  };
  return (
    <Card>
      <h2 className={styles["heading"]}>{t("report.habits")}</h2>
      <p className={styles["small"]}>{t("report.habits.lead")}</p>
      <div className={styles["habits"]}>
        <div className={styles["habitHead"]} aria-hidden="true">
          <span />
          {habits.days.map((d) => (
            <span key={d.day} className={styles["weekday"]}>
              {weekday(d.day)}
            </span>
          ))}
        </div>
        {ROWS.map((row) => (
          <div
            key={row.key}
            className={styles["habitRow"]}
            role="img"
            aria-label={tf("report.habits.rowLabel", {
              name: t(row.label),
              days: habits.days
                .map((d) => `${weekday(d.day)} ${word[state(d, row.key)]}`)
                .join(", "),
            })}
          >
            <span className={styles["habitName"]}>{t(row.label)}</span>
            {habits.days.map((d) => {
              const s = state(d, row.key);
              return (
                <span
                  key={d.day}
                  className={styles["mark"]}
                  data-state={s}
                  aria-hidden="true"
                >
                  <HabitMark state={s} />
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <Disclosure title={t("report.habits.series")}>
        <Facts
          items={habits.series.map((w) => ({
            label: tf("report.habits.window", { weeks: w.weeks }),
            value: tf("report.habits.windowValue", {
              checkin: w.checkinDays,
              meals: w.mealDays,
              workout: w.workoutDays,
              days: w.days,
            }),
          }))}
        />
      </Disclosure>
    </Card>
  );
}

/** The week in a few sentences, from the same figures as the cards. */
export function BriefCard({
  lines,
  f,
}: {
  readonly lines: readonly string[];
  readonly f: Fmt;
}) {
  return (
    <Card>
      <h2 className={styles["heading"]}>{f.t("report.brief")}</h2>
      {lines.length === 0 ? (
        <p className={styles["small"]}>{f.t("report.brief.none")}</p>
      ) : (
        <ul className={styles["brief"]}>
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}
