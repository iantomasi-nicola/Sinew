import { isIsoDate, type IsoDate } from "./calendar";
import { err, ok, type Result } from "./result";

/**
 * A race the person is preparing for: a name, a day and a distance, and optionally the time they aim for.
 * The forecast of the finishing time is NOT stored: it is recomputed from the efforts on record (a derived value).
 */
export type RaceGoalError = "invalid-id" | "invalid-name" | "invalid-day" | "invalid-distance" | "invalid-target";

export const RACE_MIN_DISTANCE_M = 1000;
export const RACE_MAX_DISTANCE_M = 100000;
export const RACE_MAX_TARGET_S = 86400;

export type RaceGoal = Readonly<{
  id: string;
  name: string;
  day: IsoDate;
  distanceMeters: number;
  /** The finishing time the person aims for; unknown is `undefined`, never 0. */
  targetSeconds?: number;
}>;

export type RaceGoalInput = RaceGoal;

export function createRaceGoal(input: RaceGoalInput): Result<RaceGoal, RaceGoalError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (typeof input.name !== "string" || input.name.trim() === "" || input.name.trim().length > 120) return err("invalid-name");
  if (typeof input.day !== "string" || !isIsoDate(input.day)) return err("invalid-day");
  const d = input.distanceMeters;
  if (typeof d !== "number" || !Number.isFinite(d) || d < RACE_MIN_DISTANCE_M || d > RACE_MAX_DISTANCE_M) return err("invalid-distance");
  const t = input.targetSeconds;
  if (t !== undefined && (typeof t !== "number" || !Number.isFinite(t) || t < 60 || t > RACE_MAX_TARGET_S)) return err("invalid-target");
  return ok(Object.freeze({ id: input.id, name: input.name.trim(), day: input.day, distanceMeters: d, ...(t === undefined ? {} : { targetSeconds: t }) }));
}
