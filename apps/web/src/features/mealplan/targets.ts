import type { Json, StoredRecord } from "@sinew/data";
import type { NutrientKey, NutrientTarget } from "@sinew/domain";
import { z } from "zod";

/**
 * The person's daily limits for energy and the three macros: their own numbers (or the ones their coach gave them), never decided by
 * the interface. There is no targets collection in `@sinew/data` yet (backlog SNW-312), so this screen owns a small one: a single record
 * with a fixed id, validated here with Zod on the way in and on the way out, like the energy profile.
 */
export const TARGETS_COLLECTION = "nutrition_targets";
export const TARGETS_ID = "5e1f0000-0000-4000-8000-000000000002";

/** The nutrients the planner compares against targets. */
export const TARGET_KEYS = ["kcal", "protein", "carbs", "fat"] as const satisfies readonly NutrientKey[];
export type TargetKey = (typeof TARGET_KEYS)[number];

/** A bound nobody reaches in a day: it stops a typo («25000») from becoming a target. */
export const TARGET_LIMIT = 20_000;

const BoundSchema = z.number().min(0).max(TARGET_LIMIT);
const RangeSchema = z
  .object({ min: BoundSchema.optional(), max: BoundSchema.optional() })
  .refine((r) => r.min === undefined || r.max === undefined || r.min <= r.max, "min is above max");
const TargetsSchema = z.object({ kcal: RangeSchema.optional(), protein: RangeSchema.optional(), carbs: RangeSchema.optional(), fat: RangeSchema.optional() });

export type NutrientTargets = Partial<Record<TargetKey, NutrientTarget>>;

export type TargetsRead = { readonly status: "missing" } | { readonly status: "invalid"; readonly reason: string } | { readonly status: "ok"; readonly targets: NutrientTargets };

function cleaned(raw: z.infer<typeof TargetsSchema>): NutrientTargets {
  const out: NutrientTargets = {};
  for (const key of TARGET_KEYS) {
    const range = raw[key];
    if (range === undefined || (range.min === undefined && range.max === undefined)) continue;
    out[key] = { ...(range.min === undefined ? {} : { min: range.min }), ...(range.max === undefined ? {} : { max: range.max }) };
  }
  return out;
}

export function readTargets(records: readonly StoredRecord[]): TargetsRead {
  const record = records.find((r) => r.id === TARGETS_ID);
  if (record === undefined) return { status: "missing" };
  const parsed = TargetsSchema.safeParse(record.data);
  if (!parsed.success) return { status: "invalid", reason: parsed.error.issues[0]?.message ?? "invalid" };
  return { status: "ok", targets: cleaned(parsed.data) };
}

/** Checks what the form collected; the same schema guards what is written. */
export function checkTargets(candidate: unknown): { readonly ok: true; readonly targets: NutrientTargets } | { readonly ok: false; readonly reason: string } {
  const parsed = TargetsSchema.safeParse(candidate);
  if (!parsed.success) return { ok: false, reason: parsed.error.issues[0]?.message ?? "invalid" };
  return { ok: true, targets: cleaned(parsed.data) };
}

export function targetsToData(targets: NutrientTargets): Json {
  const out: Record<string, Json> = {};
  for (const key of TARGET_KEYS) {
    const range = targets[key];
    if (range !== undefined) out[key] = { ...(range.min === undefined ? {} : { min: range.min }), ...(range.max === undefined ? {} : { max: range.max }) };
  }
  return out;
}
