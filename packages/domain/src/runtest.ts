import { isIsoDate, type IsoDate } from "./calendar";
import { err, ok, type Result } from "./result";

/**
 * The register of running tests (typed by the person from their own timing, so what is written is what they measured): the day a person did one, which kind, and (only if they typed it) the outcome. It is a register and
 * nothing else: no pace, no zone and no estimate is derived here, so nothing is scientific in this file. What the reminder needs is the date
 * of the latest one. The kinds are plain descriptions of the effort («5 km», «30 minutes»), not protocols; «other» is the way out.
 */
export const RUN_TEST_KINDS = ["3k", "5k", "10k", "30min", "other"] as const;
export type RunTestKind = (typeof RUN_TEST_KINDS)[number];

export const MAX_RUN_TEST_NOTE = 500;
/** Limits that catch typing errors (hours typed as seconds, metres as kilometres): not physiological limits. */
export const MAX_RUN_TEST_SECONDS = 86_400;
export const MAX_RUN_TEST_METERS = 100_000;

export type RunTestError = "invalid-id" | "invalid-day" | "invalid-kind" | "invalid-duration" | "invalid-distance" | "invalid-note";

export type RunTest = Readonly<{
  id: string;
  day: IsoDate;
  kind: RunTestKind;
  /** Seconds, only when the person typed the time. */
  durationSeconds?: number;
  /** Metres, only when the person typed the distance. */
  distanceMeters?: number;
  note?: string;
}>;

export type RunTestInput = Readonly<{ id: string; day: IsoDate; kind: RunTestKind; durationSeconds?: number; distanceMeters?: number; note?: string }>;

const between = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= max;

export function createRunTest(input: RunTestInput): Result<RunTest, RunTestError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (!isIsoDate(input.day)) return err("invalid-day");
  if (!(RUN_TEST_KINDS as readonly unknown[]).includes(input.kind)) return err("invalid-kind");
  if (input.durationSeconds !== undefined && !between(input.durationSeconds, MAX_RUN_TEST_SECONDS)) return err("invalid-duration");
  if (input.distanceMeters !== undefined && !between(input.distanceMeters, MAX_RUN_TEST_METERS)) return err("invalid-distance");
  const note = input.note?.trim();
  if (note !== undefined && note.length > MAX_RUN_TEST_NOTE) return err("invalid-note");
  return ok(
    Object.freeze({
      id: input.id,
      day: input.day,
      kind: input.kind,
      ...(input.durationSeconds === undefined ? {} : { durationSeconds: input.durationSeconds }),
      ...(input.distanceMeters === undefined ? {} : { distanceMeters: input.distanceMeters }),
      ...(note === undefined || note === "" ? {} : { note }),
    }),
  );
}
