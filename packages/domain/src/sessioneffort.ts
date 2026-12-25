import { err, ok, type Result } from "./result";

/**
 * How hard a whole session was, said by the person (session RPE, CR-10 scale of Foster). `id` IS the id of the session it describes, an
 * activity or a finished live session, so a session has one effort at most by construction. It is a record of its own because an activity
 * read from a service is written again at every read, and a value typed here must survive that. No record means «not said», never zero.
 */
export type SessionEffort = Readonly<{ id: string; rpe: number }>;

export type SessionEffortError = "invalid-id" | "invalid-rpe";

/** 0 is «rest» on the scale: a session that was done is at least 1. */
export const EFFORT_MIN = 1;
export const EFFORT_MAX = 10;

export function createSessionEffort(input: SessionEffort): Result<SessionEffort, SessionEffortError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (!Number.isInteger(input.rpe) || input.rpe < EFFORT_MIN || input.rpe > EFFORT_MAX) return err("invalid-rpe");
  return ok(Object.freeze({ id: input.id, rpe: input.rpe }));
}
