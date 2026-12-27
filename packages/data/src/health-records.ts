import { z } from "zod";
import { createHealthMeasure, GLUCOSE_MOMENTS, GLUCOSE_UNITS, isIsoDate, type HealthMeasure, type ReferenceRange, type Result } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for `health_measurements`: one record per reading (blood pressure, blood glucose) or per laboratory report (blood
 * tests). Values and ranges are written in the unit they were typed in. Same rules as the other bridges: reading goes through the
 * domain factory and ends in a one-line error, writing emits only the fields this version knows, unknown fields are ignored on read.
 */

const optional = <T extends z.ZodType>(schema: T) => schema.nullish().transform((v) => v ?? undefined);
const RangeSchema = z.object({ low: optional(z.number()), high: optional(z.number()) });
const common = { id: IdSchema, day: z.string(), time: optional(z.string()), note: optional(z.string()), attachment: optional(z.string()) };

export const HealthMeasureDataSchema = z.discriminatedUnion("kind", [
  z.object({ ...common, kind: z.literal("pressure"), systolic: z.number(), diastolic: z.number(), pulse: optional(z.number()), systolicRange: optional(RangeSchema), diastolicRange: optional(RangeSchema) }),
  z.object({ ...common, kind: z.literal("glucose"), value: z.number(), unit: z.enum(GLUCOSE_UNITS), moment: z.enum(GLUCOSE_MOMENTS), range: optional(RangeSchema) }),
  z.object({
    ...common,
    kind: z.literal("labs"),
    results: z.array(z.object({ name: z.string(), value: z.number(), bound: optional(z.enum(["below", "above"])), unit: z.string(), range: optional(RangeSchema) })),
  }),
]);

/** `undefined` fields are left out: a record never holds them. */
type Present<T> = { [K in keyof T]?: Exclude<T[K], undefined> };
const present = <T extends object>(value: T): Present<T> => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Present<T>;
const rangeTo = (range: ReferenceRange | undefined): Record<string, Json> => (range === undefined ? {} : { range: present(range) as Json });

export function healthMeasureToData(m: HealthMeasure): Json {
  const base: Record<string, Json> = { id: m.id, day: m.day, ...present({ time: m.time, note: m.note, attachment: m.attachment }), kind: m.kind };
  switch (m.kind) {
    case "pressure":
      return {
        ...base,
        systolic: m.systolic,
        diastolic: m.diastolic,
        ...present({ pulse: m.pulse }),
        ...(m.systolicRange === undefined ? {} : { systolicRange: present(m.systolicRange) as Json }),
        ...(m.diastolicRange === undefined ? {} : { diastolicRange: present(m.diastolicRange) as Json }),
      };
    case "glucose":
      return { ...base, value: m.value, unit: m.unit, moment: m.moment, ...rangeTo(m.range) };
    case "labs":
      return { ...base, results: m.results.map((r): Json => ({ name: r.name, value: r.value, ...present({ bound: r.bound }), unit: r.unit, ...rangeTo(r.range) })) };
  }
}

export function healthMeasureFromData(data: unknown): Result<HealthMeasure, string> {
  const parsed = parseWith(HealthMeasureDataSchema, data);
  if (!parsed.ok) return parsed;
  const { day } = parsed.value;
  if (!isIsoDate(day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
  const made = createHealthMeasure({ ...parsed.value, day } as Parameters<typeof createHealthMeasure>[0]);
  return made.ok ? made : fail("health measure", made.error);
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const HEALTH_COLLECTION_SCHEMAS: CollectionSchemas = {
  health_measurements: viaFactory(healthMeasureFromData),
};
