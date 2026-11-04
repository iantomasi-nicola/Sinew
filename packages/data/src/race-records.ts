import { z } from "zod";
import { createRaceGoal, isIsoDate, type RaceGoal, type Result } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/** The bridge for race goals: `race_goals`. Reading goes through `createRaceGoal`; unknown fields are ignored; writing emits only known fields. */
export const RaceGoalDataSchema = z.object({
  id: IdSchema,
  name: z.string(),
  day: z.string(),
  distanceMeters: z.number(),
  targetSeconds: z.number().optional(),
});

export function raceGoalToData(r: RaceGoal): Json {
  return { id: r.id, name: r.name, day: r.day, distanceMeters: r.distanceMeters, ...(r.targetSeconds === undefined ? {} : { targetSeconds: r.targetSeconds }) };
}

export function raceGoalFromData(data: unknown): Result<RaceGoal, string> {
  const parsed = parseWith(RaceGoalDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (!isIsoDate(raw.day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
  const made = createRaceGoal({ id: raw.id, name: raw.name, day: raw.day, distanceMeters: raw.distanceMeters, ...(raw.targetSeconds === undefined ? {} : { targetSeconds: raw.targetSeconds }) });
  return made.ok ? made : fail("race goal", made.error);
}

export const RACE_COLLECTION_SCHEMAS: CollectionSchemas = { race_goals: viaFactory(raceGoalFromData) };
