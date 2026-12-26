import { checkRecord, ensureSchemas, type DataContext, FILL_PREFERENCES_COLLECTION, FILL_PREFERENCES_ID, isFillPreferencesEmpty, FOOD_MARKS_COLLECTION, foodMarkToData, type FoodMark, fillPreferencesToData, type FillPreferences, mealLogToData, movementToData, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID, planItemToData, putRecord, recurringMealToData, removeRecord, nutritionTargetsToData, type NutritionTargets, type StoredRecord, weekTemplateToData } from "@sinew/data";
import { consumptionFromLog, createMealLogEntry, createWeekTemplate, err, ok, reversalMovement, type FreeIntakeInput, type MealLogEntry, type PlanItem, type PlanRef, type IsoDate, type Recipe, type RecurringMeal, type Result, type StockMovement, type WeekTemplate } from "@sinew/domain";
import { commitChanges } from "../../history/commitChanges";
import { consumptionIdFor, reversalIdFor } from "../pantry/actions";
import type { Changes } from "./mealplan";

/*
  Everything the Meal Plan screen WRITES. The plan is edited as a list of items in memory (so it can be undone), and what is
  stored is only the difference: new or changed items are written, removed ones become tombstones (other devices must learn of
  them), all in ONE atomic write, so a half-moved day never exists.
*/

/** Writes what an undo step or an edit changed in the plan: the shared writer of `history/commitChanges.ts`. */
export const commit = (ctx: DataContext, changes: Changes): Promise<Result<true, string>> => commitChanges(ctx, { collection: "plan_items", toData: planItemToData }, changes);

/** What eating an entry takes out of the pantry: one consumption per ingredient, each with an id derived from the entry and the food. */
function consumptionsOf(entry: MealLogEntry, recipes: ReadonlyMap<string, Recipe>): Result<readonly StockMovement[], string> {
  const movements = consumptionFromLog(entry, recipes, (foodId) => consumptionIdFor(entry.id, foodId));
  return movements.ok ? ok(movements.value) : err(String(movements.error));
}

async function writeAll(ctx: DataContext, records: readonly StoredRecord[]): Promise<Result<true, string>> {
  const outcomes = await ctx.store.write(records);
  // «stale» means a newer version of the same record is already here: for ids derived from the action that is the same fact.
  return outcomes.length === records.length ? ok(true) : err("stale");
}

/** The log entry and the consumptions it takes out of the pantry, as the records of ONE atomic write. */
async function entryRecords(ctx: DataContext, entry: MealLogEntry, recipes: ReadonlyMap<string, Recipe>): Promise<Result<readonly StoredRecord[], string>> {
  const consumptions = consumptionsOf(entry, recipes);
  if (!consumptions.ok) return err(consumptions.error);
  await ensureSchemas(ctx);
  const records: StoredRecord[] = [];
  const log = checkRecord(ctx, { collection: "meal_log", id: entry.id, data: mealLogToData(entry), hlc: ctx.clock.tick(), deleted: false });
  if (!log.ok) return err(`meal_log/${entry.id}: ${log.error}`);
  records.push(log.value);
  for (const movement of consumptions.value) {
    const checked = checkRecord(ctx, { collection: "stock_movements", id: movement.id, data: movementToData({ ...movement, recordedAt: movement.recordedAt ?? ctx.now() }), hlc: ctx.clock.tick(), deleted: false });
    if (!checked.ok) return err(`stock_movements/${movement.id}: ${checked.error}`);
    records.push(checked.value);
  }
  return ok(records);
}

async function writeEntry(ctx: DataContext, entry: MealLogEntry, recipes: ReadonlyMap<string, Recipe>): Promise<Result<MealLogEntry, string>> {
  const records = await entryRecords(ctx, entry, recipes);
  if (!records.ok) return err(records.error);
  const written = await writeAll(ctx, records.value);
  return written.ok ? ok(entry) : written;
}

/**
 * «Eaten» is a fact, not a plan: a meal log entry that points at the plan item, with the same food and quantity (or the
 * quantity really eaten, `eaten`, when it was not the planned one), AND the consumption it takes out of the pantry, written
 * together in one atomic write (a meal that is eaten but still in the stock, or the other way round, never exists). The
 * stock itself is never touched: only movements are added, and they are as large as what was eaten, not as what was planned.
 */
export async function markEaten(ctx: DataContext, item: PlanItem, recipes: ReadonlyMap<string, Recipe>, eaten?: PlanRef): Promise<Result<MealLogEntry, string>> {
  const ate = eaten ?? item.ref;
  // A planned treat is eaten as free energy that points at it; a food or recipe as a reference.
  const what = ate.kind === "free" ? { free: ate.free } : { ref: ate };
  const entry = createMealLogEntry({ id: ctx.newId(), day: item.day, slot: item.slot, ...what, plannedItemId: item.id });
  if (!entry.ok) return err(entry.error);
  return writeEntry(ctx, entry.value, recipes);
}

/** What was eaten outside the plan: a food or a recipe with the amount, or free energy (kcal with the macros the person knows). */
export type OtherMeal =
  | { readonly kind: "ref"; readonly ref: PlanRef }
  | { readonly kind: "free"; readonly free: FreeIntakeInput };

/**
 * Records something eaten OFF the plan, in ONE atomic write: the log entry and, for a food or recipe, the consumptions that leave the
 * pantry (a food that is not in the pantry gets its consumption movement all the same, like a planned meal does). Free energy has no
 * food, so it takes nothing out of any stock. It touches no plan item.
 */
export async function logOther(ctx: DataContext, input: { readonly day: IsoDate; readonly slot: string; readonly meal: OtherMeal }, recipes: ReadonlyMap<string, Recipe>): Promise<Result<MealLogEntry, string>> {
  const logged = await logOthers(ctx, { day: input.day, slot: input.slot, meals: [input.meal] }, recipes);
  const entry = logged.ok ? logged.value[0] : undefined;
  return logged.ok ? (entry === undefined ? err("empty") : ok(entry)) : logged;
}

/** Several things eaten off the plan in one meal («as yesterday»): every entry and every consumption in ONE atomic write, so a half-logged meal never exists. */
export async function logOthers(ctx: DataContext, input: { readonly day: IsoDate; readonly slot: string; readonly meals: readonly OtherMeal[] }, recipes: ReadonlyMap<string, Recipe>): Promise<Result<readonly MealLogEntry[], string>> {
  const entries: MealLogEntry[] = [];
  const records: StoredRecord[] = [];
  for (const meal of input.meals) {
    const base = { id: ctx.newId(), day: input.day, slot: input.slot };
    const entry = createMealLogEntry(meal.kind === "ref" ? { ...base, ref: meal.ref } : { ...base, free: meal.free });
    if (!entry.ok) return err(entry.error);
    const written = await entryRecords(ctx, entry.value, recipes);
    if (!written.ok) return err(written.error);
    entries.push(entry.value);
    records.push(...written.value);
  }
  if (records.length === 0) return err("empty");
  const done = await writeAll(ctx, records);
  return done.ok ? ok(entries) : done;
}

/** The records that take back «eaten» for some entries: a tombstone for each log entry and a reversal for each consumption it wrote. */
async function takeBackRecords(ctx: DataContext, entries: readonly MealLogEntry[], recipes: ReadonlyMap<string, Recipe>, today: IsoDate): Promise<Result<readonly StoredRecord[], string>> {
  await ensureSchemas(ctx);
  const records: StoredRecord[] = [];
  for (const entry of entries) {
    const current = await ctx.store.get({ collection: "meal_log", id: entry.id });
    if (current === undefined || current.deleted) continue;
    records.push({ collection: "meal_log", id: entry.id, data: null, hlc: ctx.clock.tick(), deleted: true });
    const consumptions = consumptionsOf(entry, recipes);
    // An entry whose recipe or food is gone has nothing to give back: the log entry is still taken back.
    if (!consumptions.ok) continue;
    for (const movement of consumptions.value) {
      const undo = reversalMovement(reversalIdFor(movement.id), movement.foodId, today, movement.id);
      const checked = checkRecord(ctx, { collection: "stock_movements", id: undo.id, data: movementToData({ ...undo, recordedAt: ctx.now() }), hlc: ctx.clock.tick(), deleted: false });
      if (!checked.ok) return err(`stock_movements/${undo.id}: ${checked.error}`);
      records.push(checked.value);
    }
  }
  return ok(records);
}

/**
 * Takes back «eaten»: the entries that point at the item are deleted (tombstones) and each consumption they wrote is undone by
 * a movement that points at it (the ledger is never edited). Putting them back is `markEaten` again, which is a new entry.
 */
export async function unmarkEaten(ctx: DataContext, entries: readonly MealLogEntry[], recipes: ReadonlyMap<string, Recipe>, today: IsoDate): Promise<Result<true, string>> {
  const records = await takeBackRecords(ctx, entries, recipes, today);
  if (!records.ok) return err(records.error);
  if (records.value.length === 0) return ok(true);
  return writeAll(ctx, records.value);
}

/**
 * Changes the quantity of an item that is ALREADY eaten, without unticking it: the entries that point at it are taken back (tombstone
 * and reversals) and a new entry with the corrected amount is written with its own consumptions, ALL in one atomic write, so the log and
 * the pantry never disagree and a half-corrected meal never exists. The ledger is only ever added to.
 */
export async function correctEaten(ctx: DataContext, item: PlanItem, entries: readonly MealLogEntry[], eaten: PlanRef, recipes: ReadonlyMap<string, Recipe>, today: IsoDate): Promise<Result<MealLogEntry, string>> {
  const what = eaten.kind === "free" ? { free: eaten.free } : { ref: eaten };
  const entry = createMealLogEntry({ id: ctx.newId(), day: item.day, slot: item.slot, ...what, plannedItemId: item.id });
  if (!entry.ok) return err(entry.error);
  const back = await takeBackRecords(ctx, entries, recipes, today);
  if (!back.ok) return err(back.error);
  const added = await entryRecords(ctx, entry.value, recipes);
  if (!added.ok) return err(added.error);
  const written = await writeAll(ctx, [...back.value, ...added.value]);
  return written.ok ? ok(entry.value) : written;
}

/** Writes the person's limits: the one record every screen reads (the Meal Plan, Today, Progress). */
export async function saveTargets(ctx: DataContext, targets: NutritionTargets): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: NUTRITION_TARGETS_COLLECTION, id: NUTRITION_TARGETS_ID }, nutritionTargetsToData(targets));
  if (written.ok) return ok(true);
  return err(written.error.code === "invalid-record" ? written.error.reason : written.error.code);
}

/** Writes the share of the day the person chose for some meals: the one record the filling reads. */
export async function saveFillPreferences(ctx: DataContext, preferences: FillPreferences): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: FILL_PREFERENCES_COLLECTION, id: FILL_PREFERENCES_ID }, fillPreferencesToData(preferences));
  if (written.ok) return ok(true);
  return err(written.error.code === "invalid-record" ? written.error.reason : written.error.code);
}

/** What a preferences record holds besides the shares and the pantry choice: the meals left empty and the variety. */
function mealChoices(p: FillPreferences): Omit<FillPreferences, "shares" | "ignorePantry"> {
  return { ...(p.skippedMeals === undefined ? {} : { skippedMeals: p.skippedMeals }), ...(p.maxConsecutiveDays === undefined ? {} : { maxConsecutiveDays: p.maxConsecutiveDays }) };
}

/** The preferences with the pantry choice set (`ignore`) and everything else as it was. */
export function withIgnorePantry(p: FillPreferences, ignore: boolean): FillPreferences {
  return { shares: p.shares, ...(ignore ? { ignorePantry: true as const } : {}), ...mealChoices(p) };
}

/** What «restore the shares» keeps: every choice but the shares. */
export function otherChoices(p: FillPreferences): Omit<FillPreferences, "shares"> {
  return { ...(p.ignorePantry === true ? { ignorePantry: true as const } : {}), ...mealChoices(p) };
}

/** Saves the preferences, or deletes the record when nothing is chosen any more. */
export async function writeFillPreferences(ctx: DataContext, preferences: FillPreferences): Promise<Result<true, string>> {
  if (!isFillPreferencesEmpty(preferences)) return saveFillPreferences(ctx, preferences);
  const removed = await removeRecord(ctx, { collection: FILL_PREFERENCES_COLLECTION, id: FILL_PREFERENCES_ID });
  return removed.ok ? ok(true) : err(writeError(removed.error));
}

/** Back to the plan's and the default shares: the shares go, the other choices (pantry, meals left empty, variety) are kept. */
export async function resetFillPreferences(ctx: DataContext, keep: Omit<FillPreferences, "shares"> = {}): Promise<Result<true, string>> {
  return writeFillPreferences(ctx, { ...keep, shares: {} });
}

/**
 * Takes the energy suggestion as the daily kcal limit, in one tap: the kcal ceiling becomes the suggestion (rounded to whole kcal),
 * its source is «derived», and every other limit stays as it was. A minimum above the new ceiling is dropped, because the
 * suggestion is the person's confirmation of the ceiling and a floor above it would contradict it.
 */
export async function adoptKcalSuggestion(ctx: DataContext, current: NutritionTargets, kcal: number): Promise<Result<true, string>> {
  const max = Math.round(kcal);
  const min = current.limits.kcal?.min;
  const range = min !== undefined && min <= max ? { min, max } : { max };
  return saveTargets(ctx, { limits: { ...current.limits, kcal: range }, kcalSource: "derived" });
}

/** The collection of the saved weeks. */
export const TEMPLATES_COLLECTION = "week_templates";

function writeError(error: { readonly code: string; readonly reason?: string }): string {
  return error.code === "invalid-record" ? (error.reason ?? error.code) : error.code;
}

/** Saves a template (new or renamed): one record, checked by the bridge, so a template that breaks its rules is never stored. */
export async function saveTemplate(ctx: DataContext, template: WeekTemplate): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: TEMPLATES_COLLECTION, id: template.id }, weekTemplateToData(template));
  return written.ok ? ok(true) : err(writeError(written.error));
}

/** Gives a template a new name; the entries are the ones it had. Resolves to the template as stored. */
export async function renameTemplate(ctx: DataContext, template: WeekTemplate, name: string): Promise<Result<WeekTemplate, string>> {
  const renamed = createWeekTemplate({ id: template.id, name, entries: template.entries });
  if (!renamed.ok) return err(renamed.error);
  const written = await saveTemplate(ctx, renamed.value);
  return written.ok ? ok(renamed.value) : written;
}

/** Deletes a template (a tombstone, so other devices learn of it). Undo is `saveTemplate` of the same template again. */
export async function deleteTemplate(ctx: DataContext, id: string): Promise<Result<true, string>> {
  const removed = await removeRecord(ctx, { collection: TEMPLATES_COLLECTION, id });
  return removed.ok ? ok(true) : err(writeError(removed.error));
}

/** The collection of the recurring meals. */
export const RECURRING_COLLECTION = "recurring_meals";

/** Saves a recurring meal (new, changed, paused or with a skipped day): one record, checked by the bridge. */
export async function saveRecurring(ctx: DataContext, rule: RecurringMeal): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: RECURRING_COLLECTION, id: rule.id }, recurringMealToData(rule));
  return written.ok ? ok(true) : err(writeError(written.error));
}

/** Deletes a recurring meal (a tombstone, so other devices learn of it). The plan items it once produced stay: they are the person's. */
export async function deleteRecurring(ctx: DataContext, id: string): Promise<Result<true, string>> {
  const removed = await removeRecord(ctx, { collection: RECURRING_COLLECTION, id });
  return removed.ok ? ok(true) : err(writeError(removed.error));
}

/** Marks a food or a recipe as favourite or excluded (`mark`), or takes the mark away (`null`): one record under the id of the food or recipe. */
export async function setFoodMark(ctx: DataContext, kind: FoodMark["kind"], id: string, mark: FoodMark["mark"] | null): Promise<Result<true, string>> {
  if (mark === null) {
    const removed = await removeRecord(ctx, { collection: FOOD_MARKS_COLLECTION, id });
    return removed.ok ? ok(true) : err(writeError(removed.error));
  }
  const written = await putRecord(ctx, { collection: FOOD_MARKS_COLLECTION, id }, foodMarkToData({ kind, mark }));
  return written.ok ? ok(true) : err(writeError(written.error));
}
