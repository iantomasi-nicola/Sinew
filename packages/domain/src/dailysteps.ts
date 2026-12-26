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
  /** `user`: typed by the person from their device's counter (SNW-660). It is never merged with the intervals.icu total of the same day: see `preferredSteps`. */
  source: DailyStepsSource;
  provenance: "measured";
  scope: "whole-day";
}>;

export const DAILY_STEPS_SOURCES = ["intervals", "user"] as const;
export type DailyStepsSource = (typeof DAILY_STEPS_SOURCES)[number];

export type DailyStepsError = "invalid-id" | "invalid-day" | "invalid-steps" | "invalid-source";

/** The steps of a whole day as recorded. Zero is «not recorded» (a watch left at home), so it is refused, never stored as 0. */
export function createDailySteps(input: Pick<DailySteps, "id" | "day" | "steps"> & { readonly source?: DailyStepsSource }): Result<DailySteps, DailyStepsError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (!isIsoDate(input.day)) return err("invalid-day");
  if (!Number.isSafeInteger(input.steps) || input.steps < 1 || input.steps > 200_000) return err("invalid-steps");
  const source = input.source ?? "intervals";
  if (!(DAILY_STEPS_SOURCES as readonly unknown[]).includes(source)) return err("invalid-source");
  return ok(Object.freeze({ id: input.id, day: input.day, steps: input.steps, source, provenance: "measured" as const, scope: "whole-day" as const }));
}

/** One total per day: the device's (intervals.icu) wins over a typed one, because it is the measurement; the typed one fills the days it lacks. */
export function preferredSteps(all: readonly DailySteps[]): ReadonlyMap<IsoDate, DailySteps> {
  const byDay = new Map<IsoDate, DailySteps>();
  for (const s of all) {
    const kept = byDay.get(s.day);
    if (kept === undefined || (kept.source === "user" && s.source === "intervals")) byDay.set(s.day, s);
  }
  return byDay;
}
