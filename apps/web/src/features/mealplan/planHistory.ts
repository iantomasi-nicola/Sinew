import type { History, PlanItem, TemplateError } from "@sinew/domain";
import { createStepKit } from "../../history/stepHistory";
import { changesBetween, type Action, type Changes } from "./mealplan";

/** Undo and redo of the meal plan: the shared scheme (`history/stepHistory.ts`) with this plan's notion of «the same list» and of the difference. */

export type PlanHistory = History<readonly PlanItem[], Action>;

export interface Step {
  readonly history: PlanHistory;
  /** What to write to the store for this step. */
  readonly changes: Changes;
}

const keyOf = (list: readonly PlanItem[]): string => JSON.stringify([...list].map((i) => [i.id, i.day, i.slot, i.ref, i.locked ?? false]).sort());

export const { perform, undoStep, redoStep } = createStepKit<PlanItem, Action, TemplateError, Changes>({ same: (a, b) => a.length === b.length && keyOf(a) === keyOf(b), changesBetween });
