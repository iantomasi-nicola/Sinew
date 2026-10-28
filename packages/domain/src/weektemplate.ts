import { addDays, isMonday, toDayNumber, type IsoDate } from "./calendar";
import { blank, copiesOf, createPlanRef, type PlanError, type PlanItem, type PlanRef } from "./mealplan";
import { err, ok, type Result } from "./result";

/**
 * A week template: what a week looked like, as relative days (0 = Monday .. 6 = Sunday), slots and
 * references to a food or a recipe with their quantity. It carries no plan ids, no dates and no locks:
 * applying it creates fresh, unlocked intentions with ids the caller provides. Nothing here reads a clock.
 */
export type TemplateEntry = Readonly<{
  /** Day of the week, 0 (Monday) to 6 (Sunday). */
  offset: number;
  slot: string;
  ref: PlanRef;
}>;

export type WeekTemplate = Readonly<{
  id: string;
  name: string;
  entries: readonly TemplateEntry[];
}>;

export type WeekTemplateInput = Readonly<{
  id: string;
  name: string;
  entries: readonly TemplateEntry[];
}>;

export type TemplateError = PlanError | "invalid-name" | "invalid-offset" | "empty-template";

export const MAX_TEMPLATE_NAME = 80;

function entryOf(entry: TemplateEntry): Result<TemplateEntry, TemplateError> {
  if (!Number.isInteger(entry.offset) || entry.offset < 0 || entry.offset > 6) return err("invalid-offset");
  if (blank(entry.slot)) return err("invalid-slot");
  const ref = createPlanRef(entry.ref);
  if (!ref.ok) return ref;
  return ok(Object.freeze({ offset: entry.offset, slot: entry.slot.trim(), ref: ref.value }));
}

export function createWeekTemplate(input: WeekTemplateInput): Result<WeekTemplate, TemplateError> {
  if (blank(input.id)) return err("invalid-id");
  if (blank(input.name) || input.name.trim().length > MAX_TEMPLATE_NAME) return err("invalid-name");
  if (input.entries.length === 0) return err("empty-template");
  const entries: TemplateEntry[] = [];
  for (const entry of input.entries) {
    const made = entryOf(entry);
    if (!made.ok) return made;
    entries.push(made.value);
  }
  return ok(Object.freeze({ id: input.id, name: input.name.trim(), entries: Object.freeze(entries) }));
}

/**
 * The week starting `mondayDay` as a template: ids, dates and locks are dropped, the order inside a day is kept.
 * A week with no items is `empty-template`: there is nothing to reuse.
 */
export function weekToTemplate(
  items: readonly PlanItem[],
  mondayDay: IsoDate,
  name: string,
  id: string,
): Result<WeekTemplate, TemplateError> {
  if (!isMonday(mondayDay)) return err("not-monday");
  const end = addDays(mondayDay, 6);
  const start = toDayNumber(mondayDay);
  const entries = items
    .filter((i) => i.day >= mondayDay && i.day <= end)
    .map((i) => ({ offset: toDayNumber(i.day) - start, slot: i.slot, ref: i.ref }))
    .sort((a, b) => a.offset - b.offset);
  return createWeekTemplate({ id, name, entries });
}

export type ApplyOptions = Readonly<{
  /** `replace` first clears the week, `add` keeps everything already there. */
  mode: "replace" | "add";
  /**
   * True: a locked item is never removed and no entry lands on a day+slot a locked item holds (it is reported in `skipped`).
   * False: `replace` clears the week including locked items; `add` skips nothing.
   */
  respectLocked: boolean;
}>;

export type ApplyResult = Readonly<{
  items: readonly PlanItem[];
  created: readonly PlanItem[];
  removed: readonly PlanItem[];
  /** Template entries not applied because a locked item holds their day and slot. */
  skipped: readonly TemplateEntry[];
}>;

/**
 * Applies `template` to the week starting `mondayDay`. `newIds` are given by the caller, one per entry at least,
 * in the order of the entries (ids of skipped entries are simply not used). Ids are checked against every
 * item already in the plan, removed ones included. The input is never changed.
 */
export function applyTemplate(
  template: WeekTemplate,
  items: readonly PlanItem[],
  mondayDay: IsoDate,
  newIds: readonly string[],
  options: ApplyOptions,
): Result<ApplyResult, TemplateError> {
  if (!isMonday(mondayDay)) return err("not-monday");
  const checked = createWeekTemplate(template);
  if (!checked.ok) return checked;
  const entries = checked.value.entries;
  const end = addDays(mondayDay, 6);
  const inWeek = (i: PlanItem): boolean => i.day >= mondayDay && i.day <= end;

  const heldByLock = new Set(items.filter((i) => inWeek(i) && i.locked === true).map((i) => `${i.day}|${i.slot}`));
  const applied: TemplateEntry[] = [];
  const skipped: TemplateEntry[] = [];
  for (const entry of entries) {
    const taken = options.respectLocked && heldByLock.has(`${addDays(mondayDay, entry.offset)}|${entry.slot}`);
    (taken ? skipped : applied).push(entry);
  }

  const sources: PlanItem[] = applied.map((e) => Object.freeze({ id: "", day: addDays(mondayDay, e.offset), slot: e.slot, ref: e.ref }));
  const withCopies = copiesOf(sources, newIds, items, (item) => item.day);
  if (!withCopies.ok) return withCopies;

  const created = withCopies.value.slice(items.length);
  const removed = options.mode === "replace" ? items.filter((i) => inWeek(i) && !(options.respectLocked && i.locked === true)) : [];
  const gone = new Set<PlanItem>(removed);
  return ok(Object.freeze({
    items: Object.freeze(withCopies.value.filter((i) => !gone.has(i))),
    created: Object.freeze(created),
    removed: Object.freeze(removed),
    skipped: Object.freeze(skipped),
  }));
}
