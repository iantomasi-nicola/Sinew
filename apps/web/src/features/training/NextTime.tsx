import { DEFAULT_PROGRESSION, nextTimeFor, type ExerciseNext, type Workout, workoutExercises } from "@sinew/domain";
import { List, ListItem, Section } from "@sinew/ui";
import { useMemo } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import type { TrainingFormat } from "./format";
import { describeSuggestion } from "./suggestion";
import { useExerciseSets } from "./useTraining";

/**
 * «Next time» for the strength exercises of a workout, shown on the pre-start page and in the plan (SNW-103/112): what the script
 * prescribes now, and what the progression rule of SCI-TR-05 proposes from the last session. It is the SAME function as the exercise
 * page (`nextTimeFor`) with the default range and step (change them on the exercise page); it only advises and never edits the script.
 * Without any recorded history of the exercises, or without strength exercises, nothing is drawn.
 */
export function NextTime({ runtime, workout, format }: { readonly runtime: AppRuntime; readonly workout: Workout | null; readonly format: TrainingFormat }) {
  const state = useExerciseSets(runtime);
  const rows = useMemo<readonly ExerciseNext[]>(() => (workout === null || state.status !== "ready" ? [] : nextTimeFor(workoutExercises(workout), state.sets, DEFAULT_PROGRESSION).filter((r) => r.suggestion.kind !== "no-data")), [workout, state]);
  if (rows.length === 0) return null;
  const { t, tf, fmt } = format;
  return (
    <Section title={t("ex.next")} description={t("nt.lead")}>
      <List label={t("ex.next")}>
        {rows.map((r) => (
          <ListItem
            key={r.key}
            title={<Link to={`/training/exercises/${encodeURIComponent(r.key)}`}>{r.name}</Link>}
            description={describeSuggestion(r.suggestion, format).title}
            {...(r.plannedKg === undefined ? {} : { value: tf("nt.planned", { kg: fmt.number(r.plannedKg, 1) }) })}
          />
        ))}
      </List>
    </Section>
  );
}
