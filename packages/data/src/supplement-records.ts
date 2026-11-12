import { z } from "zod";
import { createSupplement, createSupplementIntake, isIsoDate, type Result, type Supplement, type SupplementIntake } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for supplements: `supplements` (a definition: name, dose, times, days, stock) and `supplement_intakes` (a tick: one per
 * day, definition and time slot). Same rules as the other bridges: reading goes through the domain factories and ends in a one-line
 * error, writing emits only the fields this version knows, unknown fields are ignored on read.
 */

export const SupplementDataSchema = z.object({
  id: IdSchema,
  name: z.string(),
  dose: z.string().optional(),
  times: z.array(z.string()),
  days: z.array(z.number()).optional(),
  stock: z.number().optional(),
  withFood: z.boolean().optional(),
  active: z.boolean().optional(),
  since: z.string().optional(),
});

export function supplementToData(s: Supplement): Json {
  return {
    id: s.id,
    name: s.name,
    ...(s.dose === undefined ? {} : { dose: s.dose }),
    times: [...s.times],
    days: [...s.days],
    ...(s.stock === undefined ? {} : { stock: s.stock }),
    withFood: s.withFood,
    active: s.active,
    ...(s.since === undefined ? {} : { since: s.since }),
  };
}

export function supplementFromData(data: unknown): Result<Supplement, string> {
  const parsed = parseWith(SupplementDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (raw.since !== undefined && !isIsoDate(raw.since)) return fail("since", "not a real calendar date (YYYY-MM-DD)");
  const made = createSupplement({
    id: raw.id,
    name: raw.name,
    times: raw.times,
    ...(raw.dose === undefined ? {} : { dose: raw.dose }),
    ...(raw.days === undefined ? {} : { days: raw.days }),
    ...(raw.stock === undefined ? {} : { stock: raw.stock }),
    ...(raw.withFood === undefined ? {} : { withFood: raw.withFood }),
    ...(raw.active === undefined ? {} : { active: raw.active }),
    ...(raw.since === undefined ? {} : { since: raw.since }),
  });
  return made.ok ? made : fail("supplement", made.error);
}

export const SupplementIntakeDataSchema = z.object({
  id: IdSchema,
  supplementId: IdSchema,
  day: z.string(),
  slot: z.string(),
  takenAt: z.string(),
});

export function supplementIntakeToData(i: SupplementIntake): Json {
  return { id: i.id, supplementId: i.supplementId, day: i.day, slot: i.slot, takenAt: i.takenAt };
}

export function supplementIntakeFromData(data: unknown): Result<SupplementIntake, string> {
  const parsed = parseWith(SupplementIntakeDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (!isIsoDate(raw.day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
  const made = createSupplementIntake({ id: raw.id, supplementId: raw.supplementId, day: raw.day, slot: raw.slot, takenAt: raw.takenAt });
  return made.ok ? made : fail("supplement intake", made.error);
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const SUPPLEMENT_COLLECTION_SCHEMAS: CollectionSchemas = {
  supplements: viaFactory(supplementFromData),
  supplement_intakes: viaFactory(supplementIntakeFromData),
};
