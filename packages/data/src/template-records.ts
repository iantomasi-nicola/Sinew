import { z } from "zod";
import { createWeekTemplate, type Result, type WeekTemplate } from "@sinew/domain";
import { fail, IdSchema, parseWith, planRefFromData, planRefToData, PlanRefDataSchema, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for week templates (`week_templates`): one template, one record. Reading goes through
 * `createWeekTemplate`, so a template that breaks its rules (an offset outside the week, an empty name,
 * a zero quantity) is set aside on its own with a one-line error; unknown fields are ignored on read.
 */

export const WeekTemplateDataSchema = z.object({
  id: IdSchema,
  name: z.string(),
  entries: z.array(z.object({ offset: z.number(), slot: z.string(), ref: PlanRefDataSchema })),
});

export function weekTemplateToData(template: WeekTemplate): Json {
  return {
    id: template.id,
    name: template.name,
    entries: template.entries.map((e) => ({ offset: e.offset, slot: e.slot, ref: planRefToData(e.ref) })),
  };
}

export function weekTemplateFromData(data: unknown): Result<WeekTemplate, string> {
  const parsed = parseWith(WeekTemplateDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  const entries = [];
  for (const [index, entry] of raw.entries.entries()) {
    const ref = planRefFromData(`entries.${index}.ref`, entry.ref);
    if (!ref.ok) return ref;
    entries.push({ offset: entry.offset, slot: entry.slot, ref: ref.value });
  }
  const made = createWeekTemplate({ id: raw.id, name: raw.name, entries });
  return made.ok ? made : fail("week template", made.error);
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const TEMPLATE_COLLECTION_SCHEMAS: CollectionSchemas = {
  week_templates: viaFactory(weekTemplateFromData),
};
