import type { DataContext, StoredRecord } from "@sinew/data";
import { addDays, createMealLogEntry, err, ok, type IsoDate, type MealLogEntry, type Recipe, type Result } from "@sinew/domain";
import { entryRecords, writeAll, type OtherMeal } from "./actions";
import type { Data } from "./mealplan";

/*
  What is eaten off the plan, and «as yesterday». Apart from `actions.ts` on purpose: Today only needs them when a button is tapped
  (they load then), and the first visit does not pay for them (budget in docs/PERFORMANCE.md).
*/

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

/** «As yesterday»: what was eaten in `slot` on the day before `day`, each in the amount eaten, to be logged again as it was. Foods and recipes that are gone are left out. */
export function sameMealYesterday(log: readonly MealLogEntry[], data: Pick<Data, "foods" | "recipes">, day: IsoDate, slot: string): readonly (OtherMeal & { readonly label: string })[] {
  const before = addDays(day, -1);
  return log
    .filter((entry) => entry.day === before && entry.slot === slot)
    .flatMap((entry): (OtherMeal & { readonly label: string })[] => {
      const ref = entry.ref;
      if (ref === undefined) return [{ kind: "free", free: entry.free, label: entry.free.label ?? "" }];
      const label = (ref.kind === "food" ? data.foods.get(ref.foodId) : ref.kind === "recipe" ? data.recipes.get(ref.recipeId) : undefined)?.name;
      return label === undefined ? [] : [{ kind: "ref", ref, label }];
    });
}

/** Logs again, in `slot` of `day`, what was eaten in the same meal the day before (one atomic write); the caller offers Annulla. */
export function logYesterday(ctx: DataContext, data: Pick<Data, "foods" | "recipes" | "log">, day: IsoDate, slot: string): Promise<Result<readonly MealLogEntry[], string>> {
  return logOthers(ctx, { day, slot, meals: sameMealYesterday(data.log, data, day, slot) }, data.recipes);
}
