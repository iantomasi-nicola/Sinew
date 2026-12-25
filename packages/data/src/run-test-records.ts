import { z } from "zod";
import { createRunTest, isIsoDate, RUN_TEST_KINDS, type Result, type RunTest } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for `run_tests`: one record per running test the person did (day, kind, and only the outcome they typed). Same rules as the
 * other bridges: reading goes through the domain factory and ends in a one-line error, writing emits only the fields this version knows,
 * unknown fields are ignored on read, and a null is an absent field (never a 0).
 */
const optional = <T extends z.ZodType>(schema: T) => schema.nullish().transform((v) => v ?? undefined);

export const RunTestDataSchema = z.object({
  id: IdSchema,
  day: z.string(),
  kind: z.enum(RUN_TEST_KINDS),
  durationSeconds: optional(z.number()),
  distanceMeters: optional(z.number()),
  note: optional(z.string()),
});

export function runTestToData(t: RunTest): Json {
  return {
    id: t.id,
    day: t.day,
    kind: t.kind,
    ...(t.durationSeconds === undefined ? {} : { durationSeconds: t.durationSeconds }),
    ...(t.distanceMeters === undefined ? {} : { distanceMeters: t.distanceMeters }),
    ...(t.note === undefined ? {} : { note: t.note }),
  };
}

export function runTestFromData(data: unknown): Result<RunTest, string> {
  const parsed = parseWith(RunTestDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (!isIsoDate(raw.day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
  const made = createRunTest({
    id: raw.id,
    day: raw.day,
    kind: raw.kind,
    ...(raw.durationSeconds === undefined ? {} : { durationSeconds: raw.durationSeconds }),
    ...(raw.distanceMeters === undefined ? {} : { distanceMeters: raw.distanceMeters }),
    ...(raw.note === undefined ? {} : { note: raw.note }),
  });
  return made.ok ? made : fail("run test", made.error);
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const RUN_TEST_COLLECTION_SCHEMAS: CollectionSchemas = {
  run_tests: viaFactory(runTestFromData),
};
