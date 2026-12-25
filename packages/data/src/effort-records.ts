import { z } from "zod";
import { createSessionEffort, type Result, type SessionEffort } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for `session_efforts`: how hard a session was (1..10), one record per session, with the SAME id as the session. Same rules as
 * the other bridges: reading goes through the domain factory and ends in a one-line error, writing emits only the fields this version knows.
 */
export const SessionEffortDataSchema = z.object({ id: IdSchema, rpe: z.number() });

export const sessionEffortToData = (e: SessionEffort): Json => ({ id: e.id, rpe: e.rpe });

export function sessionEffortFromData(data: unknown): Result<SessionEffort, string> {
  const parsed = parseWith(SessionEffortDataSchema, data);
  if (!parsed.ok) return parsed;
  const made = createSessionEffort(parsed.value);
  return made.ok ? made : fail("session effort", made.error);
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const EFFORT_COLLECTION_SCHEMAS: CollectionSchemas = { session_efforts: viaFactory(sessionEffortFromData) };
