import { z } from "zod";
import { ok, type Result } from "@sinew/domain";
import { parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas, StoredRecord } from "./record";

/**
 * The bridge for the person's own reference values of the script editor (`script_references`): ONE record per user under a fixed id. They are
 * what «100 %» means for them (pace, FTP, heart rate) and the times assumed for a distance, a repetition and a rest. They were kept on one device only;
 * as a record they sync and export like everything else. Never filled in by the app: a value that is not there is «I don't know».
 * Resetting is deleting the record. A value that is not a positive finite number is refused with a one-line reason and the record stays in the store.
 */

export const SCRIPT_REFERENCES_COLLECTION = "script_references";
/** The id of the one record. Fixed forever. */
export const SCRIPT_REFERENCES_ID = "5e1f0000-0000-4000-8000-000000000005";

export const SCRIPT_REFERENCE_KEYS = ["paceSecondsPerKm", "ftpWatts", "hrBpm", "distancePaceSecondsPerKm", "secondsPerRep", "defaultRestSeconds"] as const;
export type ScriptReferenceKey = (typeof SCRIPT_REFERENCE_KEYS)[number];
export type ScriptReferences = Readonly<Partial<Record<ScriptReferenceKey, number>>>;

const Positive = z.number().finite().positive();
export const ScriptReferencesDataSchema = z.object({
  paceSecondsPerKm: Positive.optional(),
  ftpWatts: Positive.optional(),
  hrBpm: Positive.optional(),
  distancePaceSecondsPerKm: Positive.optional(),
  secondsPerRep: Positive.optional(),
  defaultRestSeconds: Positive.optional(),
});

export function scriptReferencesFromData(data: unknown): Result<ScriptReferences, string> {
  const parsed = parseWith(ScriptReferencesDataSchema, data);
  if (!parsed.ok) return parsed;
  const out: Partial<Record<ScriptReferenceKey, number>> = {};
  for (const key of SCRIPT_REFERENCE_KEYS) {
    const value = parsed.value[key];
    if (value !== undefined) out[key] = value;
  }
  return ok(out);
}

/** Only the values that are set (an unknown one is absent, never 0). */
export function scriptReferencesToData(refs: ScriptReferences): Json {
  const out: Record<string, number> = {};
  for (const key of SCRIPT_REFERENCE_KEYS) {
    const value = refs[key];
    if (value !== undefined) out[key] = value;
  }
  return out;
}

export type ScriptReferencesLookup =
  | { readonly status: "missing" }
  | { readonly status: "invalid"; readonly reason: string }
  | { readonly status: "ok"; readonly references: ScriptReferences };

/** The live record under the fixed id; a deleted one is `missing`, one the schema refuses is `invalid` and stays in the store. */
export function findScriptReferences(records: readonly StoredRecord[]): ScriptReferencesLookup {
  const record = records.find((r) => r.collection === SCRIPT_REFERENCES_COLLECTION && r.id === SCRIPT_REFERENCES_ID);
  if (record === undefined || record.deleted) return { status: "missing" };
  const read = scriptReferencesFromData(record.data);
  return read.ok ? { status: "ok", references: read.value } : { status: "invalid", reason: read.error };
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const SCRIPT_REFERENCES_COLLECTION_SCHEMAS: CollectionSchemas = {
  [SCRIPT_REFERENCES_COLLECTION]: viaFactory(scriptReferencesFromData),
};
