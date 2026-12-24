import { z } from "zod";
import { createCustomExercise, EXERCISE_EQUIPMENT, type CustomExercise, type Result } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for `custom_exercises`: the exercises the person added to the library by hand (SNW-062). Same rules as the other
 * bridges: reading goes through the domain factory and ends in a one-line error, writing emits only the fields this version knows,
 * unknown fields are ignored on read. An absent equipment, muscle list or note means «not said».
 */

export const CustomExerciseDataSchema = z.object({
  id: IdSchema,
  name: z.string(),
  equipment: z.enum(EXERCISE_EQUIPMENT).nullish().transform((v) => v ?? undefined),
  muscles: z.array(z.string()).nullish().transform((v) => v ?? []),
  note: z.string().nullish().transform((v) => v ?? undefined),
});

export function customExerciseToData(e: CustomExercise): Json {
  return { id: e.id, name: e.name, ...(e.equipment === undefined ? {} : { equipment: e.equipment }), muscles: [...e.muscles], ...(e.note === undefined ? {} : { note: e.note }) };
}

export function customExerciseFromData(data: unknown): Result<CustomExercise, string> {
  const parsed = parseWith(CustomExerciseDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  const made = createCustomExercise({ id: raw.id, name: raw.name, muscles: raw.muscles, ...(raw.equipment === undefined ? {} : { equipment: raw.equipment }), ...(raw.note === undefined ? {} : { note: raw.note }) });
  return made.ok ? made : fail("custom exercise", made.error);
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const CUSTOM_EXERCISE_COLLECTION_SCHEMAS: CollectionSchemas = {
  custom_exercises: viaFactory(customExerciseFromData),
};
