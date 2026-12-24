import type { Suggestion } from "@sinew/domain";
import type { TrainingFormat } from "./format";

/** The words of a progression suggestion (SCI-TR-05): ONE place, used by the exercise page, the pre-start page and the plan. */
export function describeSuggestion(suggestion: Suggestion, format: TrainingFormat): { readonly title: string; readonly body: string } {
  const { t, tf, fmt } = format;
  const kg = (value: number | null): string => (value === null ? "" : ` · ${fmt.number(value, 1)} kg`);
  switch (suggestion.kind) {
    case "no-data":
      return { title: t("ex.s.none"), body: t("ex.s.noneBody") };
    case "increase-load":
      return { title: tf("ex.s.increase", { from: fmt.number(suggestion.fromKg, 1), to: fmt.number(suggestion.toKg, 1) }), body: tf("ex.s.increaseBody", { reps: String(suggestion.reps) }) };
    case "add-reps":
      return { title: tf("ex.s.reps", { reps: String(suggestion.reps) }) + kg(suggestion.loadKg), body: t("ex.s.repsBody") };
    case "repeat":
      return { title: tf("ex.s.repeat", { reps: String(suggestion.reps) }) + kg(suggestion.loadKg), body: t(suggestion.reason === "limit-set" ? "ex.s.limitBody" : "ex.s.stepBody") };
  }
}
