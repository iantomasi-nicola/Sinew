import { plannedWorkoutToData } from "@sinew/data";
import type { History, PlannedWorkout, TrainingPlanError } from "@sinew/domain";
import { createStepKit } from "../../history/stepHistory";
import { changesBetween, type Action, type Changes } from "./training";

/** Undo and redo of the training plan: the shared scheme (`history/stepHistory.ts`) with this plan's notion of «the same list» and of the difference. */

export type PlanHistory = History<readonly PlannedWorkout[], Action>;

export interface Step {
  readonly history: PlanHistory;
  /** What to write to the store for this step. */
  readonly changes: Changes;
}

const keyOf = (list: readonly PlannedWorkout[]): string => JSON.stringify(list.map((w) => JSON.stringify(plannedWorkoutToData(w))).sort());

export const { perform, undoStep, redoStep } = createStepKit<PlannedWorkout, Action, TrainingPlanError, Changes>({ same: (a, b) => keyOf(a) === keyOf(b), changesBetween });
