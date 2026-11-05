import { z } from "zod";
import { ok, type NutrientKey, type NutrientTarget, type Result } from "@sinew/domain";
import { parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas, StoredRecord } from "./record";

/**
 * The bridge for the person's daily limits for energy and the three macros (`nutrition_targets`): ONE record per user under a
 * fixed id, the single place where «how many kcal a day» is written. The Meal Plan compares the plan and the eaten food with it,
 * Today shows it, Progress compares the average intake with it, and Energy offers a suggestion that is only ever written HERE
 * (with `kcalSource: "derived"`, a one-tap confirmation); no other screen keeps its own number.
 *
 * The data contract is the one the Meal Plan has been writing (`kcal|protein|carbs|fat` → `{min?, max?}`), plus the optional
 * `kcalSource`: a record written before this bridge reads unchanged. A range with neither bound is not stored; `min` above `max`
 * or a bound outside 0..20 000 is refused with a one-line reason and the record stays in the store, untouched.
 */

export const NUTRITION_TARGETS_COLLECTION = "nutrition_targets";
/** The id of the one limits record. Fixed forever: it is the id the Meal Plan has been writing. */
export const NUTRITION_TARGETS_ID = "5e1f0000-0000-4000-8000-000000000002";

/** The nutrients that have a limit. */
export const NUTRITION_TARGET_KEYS = ["kcal", "protein", "carbs", "fat"] as const satisfies readonly NutrientKey[];
export type NutritionTargetKey = (typeof NUTRITION_TARGET_KEYS)[number];

/** A bound nobody reaches in a day: it stops a typo («25000») from becoming a limit. */
export const NUTRITION_TARGET_LIMIT = 20_000;

/** Where the kcal limit comes from: typed by the person, or taken from the suggestion of the Energy screen and confirmed. */
export const KCAL_SOURCES = ["declared", "derived"] as const;
export type KcalSource = (typeof KCAL_SOURCES)[number];

export type NutritionLimits = Partial<Record<NutritionTargetKey, NutrientTarget>>;

export type NutritionTargets = Readonly<{
  limits: NutritionLimits;
  /** `null` when the kcal limit has no source on record (older records, or no kcal limit). */
  kcalSource: KcalSource | null;
}>;

const BoundSchema = z.number().min(0).max(NUTRITION_TARGET_LIMIT);
const RangeSchema = z
  .object({ min: BoundSchema.optional(), max: BoundSchema.optional() })
  .refine((r) => r.min === undefined || r.max === undefined || r.min <= r.max, "min is above max");
export const NutritionTargetsDataSchema = z.object({
  kcal: RangeSchema.optional(),
  protein: RangeSchema.optional(),
  carbs: RangeSchema.optional(),
  fat: RangeSchema.optional(),
  kcalSource: z.enum(KCAL_SOURCES).optional(),
});

function cleaned(raw: z.infer<typeof NutritionTargetsDataSchema>): NutritionTargets {
  const limits: Partial<Record<NutritionTargetKey, NutrientTarget>> = {};
  for (const key of NUTRITION_TARGET_KEYS) {
    const range = raw[key];
    if (range === undefined || (range.min === undefined && range.max === undefined)) continue;
    limits[key] = { ...(range.min === undefined ? {} : { min: range.min }), ...(range.max === undefined ? {} : { max: range.max }) };
  }
  // A source of the kcal limit means nothing without a kcal limit.
  return { limits, kcalSource: limits.kcal === undefined ? null : (raw.kcalSource ?? null) };
}

/** Reads and checks limits from record data or from what a form collected: the same schema guards both directions. */
export function nutritionTargetsFromData(data: unknown): Result<NutritionTargets, string> {
  const parsed = parseWith(NutritionTargetsDataSchema, data);
  if (!parsed.ok) return parsed;
  return ok(cleaned(parsed.value));
}

/** The data of the record: only the bounds that are set (unset is absent, never 0). */
export function nutritionTargetsToData(targets: NutritionTargets): Json {
  const out: Record<string, Json> = {};
  for (const key of NUTRITION_TARGET_KEYS) {
    const range = targets.limits[key];
    if (range !== undefined) out[key] = { ...(range.min === undefined ? {} : { min: range.min }), ...(range.max === undefined ? {} : { max: range.max }) };
  }
  if (targets.limits.kcal !== undefined && targets.kcalSource !== null) out["kcalSource"] = targets.kcalSource;
  return out;
}

export type NutritionTargetsLookup =
  | { readonly status: "missing" }
  | { readonly status: "invalid"; readonly reason: string }
  | { readonly status: "ok"; readonly targets: NutritionLimits; readonly kcalSource: KcalSource | null };

/**
 * The limits among the records of the store: the live record under the fixed id. A deleted one is `missing`; one the schema
 * refuses is `invalid` with its one-line reason (it stays in the store, nothing is rewritten).
 */
export function findNutritionTargets(records: readonly StoredRecord[]): NutritionTargetsLookup {
  const record = records.find((r) => r.collection === NUTRITION_TARGETS_COLLECTION && r.id === NUTRITION_TARGETS_ID);
  if (record === undefined || record.deleted) return { status: "missing" };
  const read = nutritionTargetsFromData(record.data);
  return read.ok ? { status: "ok", targets: read.value.limits, kcalSource: read.value.kcalSource } : { status: "invalid", reason: read.error };
}

/**
 * The single energy figure other screens compare an average with: the maximum if there is one (a limit to stay under), otherwise
 * the minimum; with both bounds, the middle of the range, since neither bound alone is «the» target. `null` when there is no kcal
 * limit (never 0).
 */
export function kcalReference(limits: NutritionLimits): number | null {
  const range = limits.kcal;
  if (range === undefined) return null;
  if (range.min !== undefined && range.max !== undefined) return (range.min + range.max) / 2;
  return range.max ?? range.min ?? null;
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const NUTRITION_TARGETS_COLLECTION_SCHEMAS: CollectionSchemas = {
  [NUTRITION_TARGETS_COLLECTION]: viaFactory(nutritionTargetsFromData),
};
