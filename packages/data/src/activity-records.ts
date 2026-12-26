import { z } from "zod";
import { ACTIVITY_SOURCES, DAILY_STEPS_SOURCES, createActivity, createDailySteps, isIsoDate, ok, type Activity, type DailySteps, type Result } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for what was actually done: `activities` (one record per recorded session, whoever recorded it) and
 * `daily_steps` (the steps of a whole day). Same rules as the other bridges: reading goes through the domain
 * factories and ends in a one-line error, writing emits only the fields this version knows, unknown fields are ignored.
 */

const opt = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } => (value === undefined ? {} : ({ [key]: value } as { [P in K]?: V }));

// ---------------------------------------------------------------- activities

export const ActivityDataSchema = z.object({
  id: IdSchema,
  source: z.enum(ACTIVITY_SOURCES),
  sport: z.string(),
  day: z.string(),
  startMinute: z.number().optional(),
  durationSeconds: z.number(),
  distanceMeters: z.number().optional(),
  elevationGainMeters: z.number().optional(),
  avgHeartRate: z.number().optional(),
  energyKcal: z.number().optional(),
  externalId: z.string().optional(),
});

export function activityToData(a: Activity): Json {
  return {
    id: a.id,
    source: a.source,
    sport: a.sport,
    day: a.day,
    ...(a.startMinute === undefined ? {} : { startMinute: a.startMinute }),
    durationSeconds: a.durationSeconds,
    ...(a.distanceMeters === undefined ? {} : { distanceMeters: a.distanceMeters }),
    ...(a.elevationGainMeters === undefined ? {} : { elevationGainMeters: a.elevationGainMeters }),
    ...(a.avgHeartRate === undefined ? {} : { avgHeartRate: a.avgHeartRate }),
    ...(a.energyKcal === undefined ? {} : { energyKcal: a.energyKcal }),
    ...(a.externalId === undefined ? {} : { externalId: a.externalId }),
  };
}

export function activityFromData(data: unknown): Result<Activity, string> {
  const parsed = parseWith(ActivityDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (!isIsoDate(raw.day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
  const made = createActivity({
    id: raw.id,
    source: raw.source,
    sport: raw.sport,
    day: raw.day,
    ...opt("startMinute", raw.startMinute),
    durationSeconds: raw.durationSeconds,
    ...opt("distanceMeters", raw.distanceMeters),
    ...opt("elevationGainMeters", raw.elevationGainMeters),
    ...opt("avgHeartRate", raw.avgHeartRate),
    ...opt("energyKcal", raw.energyKcal),
    ...opt("externalId", raw.externalId),
  });
  return made.ok ? made : fail("activity", made.error);
}

// ---------------------------------------------------------------- daily steps

export const DailyStepsDataSchema = z.object({
  id: IdSchema,
  day: z.string(),
  steps: z.number(),
  /** Absent in records written before typed steps existed: those came from intervals.icu. */
  source: z.enum(DAILY_STEPS_SOURCES).optional(),
});

export function dailyStepsToData(s: DailySteps): Json {
  return { id: s.id, day: s.day, steps: s.steps, source: s.source };
}

export function dailyStepsFromData(data: unknown): Result<DailySteps, string> {
  const parsed = parseWith(DailyStepsDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (!isIsoDate(raw.day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
  const made = createDailySteps({ id: raw.id, day: raw.day, steps: raw.steps, ...(raw.source === undefined ? {} : { source: raw.source }) });
  return made.ok ? ok(made.value) : fail("daily steps", made.error);
}

// ---------------------------------------------------------------- collection schemas

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const ACTIVITY_COLLECTION_SCHEMAS: CollectionSchemas = {
  activities: viaFactory(activityFromData),
  daily_steps: viaFactory(dailyStepsFromData),
};
