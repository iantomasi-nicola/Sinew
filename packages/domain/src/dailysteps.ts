import { isIsoDate, type IsoDate } from "./calendar";
import { err, ok, type Result } from "./result";

/**
 * The daily step total of the device, as intervals.icu got it. It covers the WHOLE day, so it includes the steps taken
 * during recorded activities: anything that derives everyday movement from it must take those out (a science choice,
 * not made here), or the same steps would count as activity and as everyday movement.
 */
export type DailySteps = Readonly<{
  id: string;
  day: IsoDate;
  steps: number;
  source: "intervals";
  provenance: "measured";
  scope: "whole-day";
}>;

export type DailyStepsError = "invalid-id" | "invalid-day" | "invalid-steps";

/** The steps of a whole day as recorded. Zero is «not recorded» (a watch left at home), so it is refused, never stored as 0. */
export function createDailySteps(input: Pick<DailySteps, "id" | "day" | "steps">): Result<DailySteps, DailyStepsError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (!isIsoDate(input.day)) return err("invalid-day");
  if (!Number.isSafeInteger(input.steps) || input.steps < 1 || input.steps > 200_000) return err("invalid-steps");
  return ok(Object.freeze({ id: input.id, day: input.day, steps: input.steps, source: "intervals" as const, provenance: "measured" as const, scope: "whole-day" as const }));
}
