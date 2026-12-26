import type { Fmt } from "./format";
import type { WeekReport } from "./report";

/** A signed number for a difference: «+120», «−80». */
const signed = (value: number, f: Fmt, digits: number): string => `${value > 0 ? "+" : value < 0 ? "−" : ""}${f.num(Math.abs(value), digits)}`;

/**
 * The week in a few plain sentences, written from the figures of the report and nothing else (no model, no new calculation): a mean that
 * needs data it does not have is left out, never filled with a zero. Returns the lines in the order they matter.
 */
export function weekBrief(report: WeekReport, f: Fmt): readonly string[] {
  const { tf } = f;
  const lines: string[] = [];
  const { nutrition, body, training } = report;
  if (nutrition.status === "ready" && nutrition.loggedDays > 0) {
    const kcalRow = nutrition.rows.find((row) => row.key === "kcal");
    const mean = kcalRow?.perDay ?? null;
    if (mean !== null) {
      const limit = kcalRow?.limit ?? null;
      const goal = limit?.max ?? limit?.min ?? null;
      const diff = goal === null ? 0 : mean - goal;
      const values = { kcal: f.num(mean, 0), days: nutrition.loggedDays, diff: f.num(Math.abs(diff), 0) };
      // A mean inside a range or at the goal says only the mean; a gap is said with its direction in words.
      const outside = limit !== null && goal !== null && (limit.max !== undefined ? diff > 0 : diff < 0);
      lines.push(tf(outside ? (diff > 0 ? "report.brief.energyOver" : "report.brief.energyUnder") : "report.brief.energy", values));
    }
    if (nutrition.daysInLimit !== null && nutrition.daysInLimit.of > 0) lines.push(tf("report.brief.inLimit", { count: nutrition.daysInLimit.count, of: nutrition.daysInLimit.of }));
    const protein = nutrition.rows.find((row) => row.key === "protein")?.perDay ?? null;
    if (protein !== null) lines.push(tf("report.brief.protein", { value: f.num(protein, 0) }));
    if (mean !== null && nutrition.previous.kcal !== null) lines.push(tf("report.brief.vsPrev", { diff: signed(mean - nutrition.previous.kcal, f, 0) }));
  }
  if (body.weightMean !== null) {
    lines.push(body.weightChange === null ? tf("report.brief.weightNow", { value: f.num(body.weightMean, 1) }) : tf("report.brief.weight", { value: f.num(body.weightMean, 1), diff: signed(body.weightChange, f, 1) }));
  }
  if (training.done > 0) lines.push(training.planned > 0 ? tf("report.brief.training", { done: training.done, planned: training.planned }) : tf("report.brief.trainingFree", { done: training.done }));
  return lines;
}
