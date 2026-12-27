import type { Cell, ExportTable } from "@sinew/data";
import type { Fmt } from "./format";
import type { WeekReport } from "./report";

/*
  The week as ONE table for a spreadsheet (SNW-883): a row per figure, with its unit; what was not recorded is an EMPTY cell, never a zero.
  The same figures as the cards, nothing recomputed. `toCsv` of @sinew/data writes it (quoting, formula guard, decimal separator).
*/

const text = (value: string): Cell => ({ kind: "text", value });
const number = (value: number | null, digits: number): Cell => (value === null ? null : { kind: "number", value: value.toFixed(digits) });

export function reportTable(report: WeekReport, f: Fmt): ExportTable {
  const { t } = f;
  const rows: Cell[][] = [];
  const add = (section: string, measure: string, value: number | null, digits: number, unit: string): void => {
    rows.push([text(section), text(measure), number(value, digits), unit === "" ? null : text(unit)]);
  };
  const n = report.nutrition;
  const nutrition = t("report.nutrition");
  if (n.status === "ready") {
    for (const row of n.rows) add(nutrition, t(`report.csv.${row.key}`), row.perDay ?? null, row.key === "kcal" ? 0 : 1, row.key === "kcal" ? "kcal/day" : "g/day");
    add(nutrition, t("report.csv.loggedDays"), n.loggedDays, 0, "");
  }
  const tr = report.training;
  const training = t("report.training");
  add(training, t("report.training.done"), tr.done, 0, "");
  add(training, t("report.csv.planned"), tr.planned, 0, "");
  add(training, t("report.csv.missed"), tr.missed.length, 0, "");
  add(training, t("report.training.time"), tr.seconds, 0, "s");
  add(training, t("report.training.distance"), tr.meters === null ? null : tr.meters / 1000, 2, "km");
  add(training, t("report.training.volume"), tr.volumeKg, 0, "kg");
  add(training, t("report.training.records"), tr.recordsBeaten, 0, "");
  const body = t("report.body");
  add(body, t("report.body.weight"), report.body.weightMean, 1, "kg");
  add(body, t("report.body.sleep"), report.body.sleepMinutes?.mean ?? null, 0, "min");
  add(body, t("report.body.hr"), report.body.restingHeartRate?.mean ?? null, 0, "bpm");
  for (const row of report.body.hrv) add(body, t(`report.body.hrv.${row.method}`), row.mean, 1, "ms");
  add(body, t("report.body.doms"), report.body.doms?.mean ?? null, 1, "");
  add(body, t("report.body.water"), report.body.waterMl?.mean ?? null, 0, "ml");
  if (report.spending.status === "ready") {
    const total = report.spending.total;
    rows.push([text(t("report.spending")), text(t("report.spending.spent")), number(total === null ? null : total.minor / 100, 2), total === null ? null : text(total.currency)]);
    add(t("report.spending"), t("report.csv.unpriced"), report.spending.unpriced, 0, "");
  }
  const habits = t("report.habits");
  add(habits, t("report.habits.checkin"), report.habits.checkins, 0, "");
  add(habits, t("report.habits.meals"), report.habits.mealDays, 0, "");
  add(habits, t("report.habits.workout"), report.habits.workoutDays, 0, "");
  add(t("report.photos"), t("report.csv.photos"), report.photos, 0, "");
  const head = (key: string, header: string, unit: string | null) => ({ key, header, unit });
  return {
    name: `report-${report.monday}`,
    columns: [head("section", t("report.csv.section"), null), head("measure", t("report.csv.measure"), null), head("value", t("report.csv.value"), null), head("unit", t("report.csv.unit"), null)],
    rows,
  };
}
