import { z } from "zod";
import { createRecurringMeal, isIsoDate, type RecurringMeal, type Result } from "@sinew/domain";
import { fail, IdSchema, parseWith, planRefFromData, planRefToData, PlanRefDataSchema, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for recurring meals (`recurring_meals`): one rule, one record. Reading goes through `createRecurringMeal`, so a rule
 * that breaks its rules (no day, no food, a zero quantity) is set aside on its own with a one-line error. Unknown fields are ignored.
 */

export const RecurringMealDataSchema = z.object({
  id: IdSchema,
  name: z.string(),
  slot: z.string(),
  weekdays: z.array(z.number()),
  refs: z.array(PlanRefDataSchema),
  paused: z.boolean().default(false),
  skipped: z.array(z.string()).default([]),
});

export function recurringMealToData(rule: RecurringMeal): Json {
  return {
    id: rule.id,
    name: rule.name,
    slot: rule.slot,
    weekdays: [...rule.weekdays],
    refs: rule.refs.map(planRefToData),
    paused: rule.paused,
    skipped: [...rule.skipped],
  };
}

export function recurringMealFromData(data: unknown): Result<RecurringMeal, string> {
  const parsed = parseWith(RecurringMealDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  const refs = [];
  for (const [index, ref] of raw.refs.entries()) {
    const read = planRefFromData(`refs.${index}`, ref);
    if (!read.ok) return read;
    refs.push(read.value);
  }
  const skipped = raw.skipped.filter(isIsoDate);
  if (skipped.length !== raw.skipped.length) return fail("skipped", "not a date");
  const made = createRecurringMeal({ id: raw.id, name: raw.name, slot: raw.slot, weekdays: raw.weekdays, refs, paused: raw.paused, skipped });
  return made.ok ? made : fail("recurring meal", made.error);
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const RECURRING_COLLECTION_SCHEMAS: CollectionSchemas = {
  recurring_meals: viaFactory(recurringMealFromData),
};
