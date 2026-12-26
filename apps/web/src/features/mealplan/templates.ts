import { addDays, applyTemplate, err, ok, type IsoDate, type PlanItem, type Result, type TemplateError, type WeekTemplate } from "@sinew/domain";

/*
  Applying a week template, as a PURE function over the plan. The domain's `applyTemplate` knows about locked items; the plan screen
  also knows which items were already EATEN. An eaten meal is a fact: it is never removed, and no template entry lands on its meal.
  So for the domain call an eaten item counts as locked, and the original items (not the guarded copies) are what comes back.
*/

export type TemplateMode = "replace" | "add";

export interface TemplateOutcome {
  /** The whole plan after the template is applied. */
  readonly items: readonly PlanItem[];
  readonly created: readonly PlanItem[];
  readonly removed: readonly PlanItem[];
  /** Template entries that were not applied because a locked or eaten item holds their day and meal. */
  readonly skipped: number;
}

/** On how many different days of the week a template has meals. */
export const templateDays = (template: WeekTemplate): number => new Set(template.entries.map((e) => e.offset)).size;

/** How many ids `planTemplate` needs: one per entry of the template. */
export const idsNeeded = (template: WeekTemplate): number => template.entries.length;

export function planTemplate(
  template: WeekTemplate,
  plan: readonly PlanItem[],
  monday: IsoDate,
  eatenIds: ReadonlySet<string>,
  mode: TemplateMode,
  newIds: readonly string[],
): Result<TemplateOutcome, TemplateError> {
  const originals = new Map(plan.map((item) => [item.id, item]));
  // Merging removes nothing, so an eaten meal needs no guard there; a locked one still keeps its meal (the domain's rule).
  const guarded = mode === "replace" ? plan.map((item) => (eatenIds.has(item.id) && item.locked !== true ? Object.freeze({ ...item, locked: true }) : item)) : plan;
  const applied = applyTemplate(template, guarded, monday, newIds, { mode, respectLocked: true });
  if (!applied.ok) return applied;
  const back = (item: PlanItem): PlanItem => originals.get(item.id) ?? item;
  return ok({
    items: applied.value.items.map(back),
    created: applied.value.created,
    removed: applied.value.removed.map(back),
    skipped: applied.value.skipped.length,
  });
}

/** Most weeks one application may reach (a month). */
export const MAX_WEEKS = 4;

export interface WeeksOutcome {
  /** The whole plan after every week is applied. */
  readonly items: readonly PlanItem[];
  /** What each week gets, in order: for the preview by week. */
  readonly weeks: readonly { readonly monday: IsoDate; readonly outcome: TemplateOutcome }[];
  readonly skipped: number;
}

/**
 * The template applied to `weeks` consecutive weeks from `monday`, week by week over the plan that the previous week left (so a
 * locked or eaten meal keeps its place in each week), as ONE result: one undoable step. `newIds` holds one id per entry per week.
 */
export function planTemplateWeeks(
  template: WeekTemplate,
  plan: readonly PlanItem[],
  monday: IsoDate,
  weeks: number,
  eatenIds: ReadonlySet<string>,
  mode: TemplateMode,
  newIds: readonly string[],
): Result<WeeksOutcome, TemplateError> {
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > MAX_WEEKS) return err("invalid-day");
  const per = idsNeeded(template);
  let items = plan;
  const outcomes: { monday: IsoDate; outcome: TemplateOutcome }[] = [];
  for (let w = 0; w < weeks; w += 1) {
    const week = addDays(monday, 7 * w);
    const result = planTemplate(template, items, week, eatenIds, mode, newIds.slice(w * per, (w + 1) * per));
    if (!result.ok) return result;
    items = result.value.items;
    outcomes.push({ monday: week, outcome: result.value });
  }
  return ok({ items, weeks: outcomes, skipped: outcomes.reduce((n, o) => n + o.outcome.skipped, 0) });
}

export interface DayChange {
  readonly day: IsoDate;
  readonly added: number;
  readonly removed: number;
}

/** What changes on each day of the week, for the preview: only the days that change, in order. */
export function changesByDay(outcome: TemplateOutcome, monday: IsoDate): readonly DayChange[] {
  const days: DayChange[] = [];
  for (let i = 0; i < 7; i += 1) {
    const day = addDays(monday, i);
    const added = outcome.created.filter((item) => item.day === day).length;
    const removed = outcome.removed.filter((item) => item.day === day).length;
    if (added + removed > 0) days.push({ day, added, removed });
  }
  return days;
}
