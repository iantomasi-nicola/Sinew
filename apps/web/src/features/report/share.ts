import type { Fmt } from "./format";
import type { WeekReport } from "./report";

/**
 * The week as plain text, to paste into a message or keep as a note. Pure: it writes only what the report knows, and
 * what is unknown says «not recorded» (never a zero).
 */
export function reportText(report: WeekReport, f: Fmt): string {
  const { t, tf, num } = f;
  const none = t("report.text.notRecorded");
  const lines: string[] = [tf("report.text.title", { from: f.day(report.monday), to: f.day(report.sunday) }), ""];

  const n = report.nutrition;
  const kcal = n.status === "ready" ? n.rows.find((r) => r.key === "kcal") : undefined;
  if (n.status === "ready" && n.loggedDays > 0 && kcal?.perDay != null) {
    lines.push(tf("report.text.kcal", { value: num(kcal.perDay, 0), days: n.loggedDays, elapsed: n.elapsedDays, coverage: num(kcal.coverage * 100, 0) }));
    const grams = (key: "protein" | "carbs" | "fat"): string => {
      const perDay = n.rows.find((r) => r.key === key)?.perDay;
      return perDay == null ? none : tf("report.nutrition.gramsDay", { value: num(perDay, 0) });
    };
    lines.push(tf("report.text.macros", { protein: grams("protein"), carbs: grams("carbs"), fat: grams("fat") }));
  } else {
    lines.push(`${t("report.nutrition")}: ${none}`);
  }

  const tr = report.training;
  lines.push(tf("report.text.training", { done: tr.done, planned: tr.planned, time: tr.seconds === null ? none : f.duration(tr.seconds) }));
  if (tr.recordsBeaten > 0) lines.push(tf("report.text.records", { count: tr.recordsBeaten }));

  if (report.photos > 0) lines.push(tf("report.text.photos", { count: report.photos }));

  if (report.body.weightMean !== null) lines.push(tf("report.text.weight", { value: tf("report.body.kg", { value: num(report.body.weightMean, 1) }) }));

  const s = report.spending;
  if (s.status === "ready") {
    const value = s.total === null ? none : f.money(s.total);
    lines.push(s.unpriced > 0 ? tf("report.text.spendingMissing", { value, count: s.unpriced }) : tf("report.text.spending", { value }));
  }

  lines.push(tf("report.text.habits", { checkin: report.habits.checkins, meals: report.habits.mealDays, workout: report.habits.workoutDays }));
  return lines.join("\n");
}
