import { z } from "zod";
import { createGear, createGearUse, isIsoDate, type Gear, type GearUse, type Result } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for gear: `gear_items` (shoes, bikes, watches with the person's own replacement limit) and `gear_uses` (one record per
 * «this session used this gear»; the id comes from the pair, so linking twice is one record). Same rules as the other bridges:
 * reading goes through the domain factories and ends in a one-line error, writing emits only the fields this version knows.
 */
const optional = <T extends z.ZodType>(schema: T) => schema.nullish().transform((v) => v ?? undefined);

export const GearDataSchema = z.object({
  id: IdSchema,
  name: z.string(),
  kind: z.string(),
  sports: z.array(z.string()).nullish().transform((v) => v ?? []),
  startMeters: optional(z.number()),
  startSeconds: optional(z.number()),
  since: optional(z.string()),
  retiredOn: optional(z.string()),
  limitMeters: optional(z.number()),
  limitSeconds: optional(z.number()),
  note: optional(z.string()),
});

const opt = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } => (value === undefined ? {} : ({ [key]: value } as { [P in K]?: V }));

export function gearToData(g: Gear): Json {
  return {
    id: g.id,
    name: g.name,
    kind: g.kind,
    sports: [...g.sports],
    startMeters: g.startMeters,
    startSeconds: g.startSeconds,
    ...opt("since", g.since),
    ...opt("retiredOn", g.retiredOn),
    ...opt("limitMeters", g.limitMeters),
    ...opt("limitSeconds", g.limitSeconds),
    ...opt("note", g.note),
  };
}

export function gearFromData(data: unknown): Result<Gear, string> {
  const parsed = parseWith(GearDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  for (const [field, value] of [["since", raw.since], ["retiredOn", raw.retiredOn]] as const) {
    if (value !== undefined && !isIsoDate(value)) return fail(field, "not a real calendar date (YYYY-MM-DD)");
  }
  const made = createGear({
    id: raw.id,
    name: raw.name,
    kind: raw.kind,
    sports: raw.sports,
    ...opt("startMeters", raw.startMeters),
    ...opt("startSeconds", raw.startSeconds),
    ...opt("since", raw.since),
    ...opt("retiredOn", raw.retiredOn),
    ...opt("limitMeters", raw.limitMeters),
    ...opt("limitSeconds", raw.limitSeconds),
    ...opt("note", raw.note),
  });
  return made.ok ? made : fail("gear", made.error);
}

export const GearUseDataSchema = z.object({ id: IdSchema, activityId: z.string(), gearId: IdSchema });

export const gearUseToData = (u: GearUse): Json => ({ id: u.id, activityId: u.activityId, gearId: u.gearId });

export function gearUseFromData(data: unknown): Result<GearUse, string> {
  const parsed = parseWith(GearUseDataSchema, data);
  if (!parsed.ok) return parsed;
  const made = createGearUse(parsed.value);
  return made.ok ? made : fail("gear use", made.error);
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const GEAR_COLLECTION_SCHEMAS: CollectionSchemas = {
  gear_items: viaFactory(gearFromData),
  gear_uses: viaFactory(gearUseFromData),
};
