import { z } from "zod";
import { createRunTest, isIsoDate, type Result, type RunTest, type RunTestInput } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for `run_tests`: one record per running test the person did (day, kind, and only the outcome they typed). Same rules as the
 * other bridges: reading goes through the domain factory and ends in a one-line error, writing emits only the fields this version knows,
 * unknown fields are ignored on read, and a null is an absent field (never a 0).
 */
export const RunTestDataSchema = z.object({
  id: IdSchema,
  day: z.string(),
  /** Checked by the domain factory, which knows the kinds. */
  kind: z.string(),
  durationSeconds: z.number().nullish(),
  distanceMeters: z.number().nullish(),
  note: z.string().nullish(),
});

/** A test holds exactly the fields it was given: the record is the test itself. */
export const runTestToData = (t: RunTest): Json => ({ ...t });

export function runTestFromData(data: unknown): Result<RunTest, string> {
  const parsed = parseWith(RunTestDataSchema, data);
  if (!parsed.ok) return parsed;
  // A null is an absent field (never a 0).
  const raw = Object.fromEntries(Object.entries(parsed.value).filter(([, v]) => v != null)) as RunTestInput;
  if (!isIsoDate(raw.day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
  const made = createRunTest(raw);
  return made.ok ? made : fail("run test", made.error);
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const RUN_TEST_COLLECTION_SCHEMAS: CollectionSchemas = {
  run_tests: viaFactory(runTestFromData),
};
