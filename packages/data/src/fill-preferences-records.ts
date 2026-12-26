import { z } from "zod";
import { err, ok, type Result } from "@sinew/domain";
import { parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas, StoredRecord } from "./record";

/**
 * The bridge for the person's choices for the filling of the Meal Plan (`fill_preferences`): ONE record per user under a fixed id.
 * It holds the share of the day the person wants for each meal (SNW-981); without the record, or without a meal in it, the
 * filling uses the shares of the plan and the defaults. The record syncs and is exported like any other. Resetting is deleting
 * the record: the defaults come back and nothing else is kept.
 *
 * A share is a positive number in percent (the filling only uses the proportions between meals). Meals are named by the label
 * the plan uses («Colazione», «lunch»); a bound outside 1..100, an empty label or more than `FILL_PREFERENCES_MAX_MEALS` meals
 * is refused with a one-line reason and the record stays in the store, untouched.
 */

export const FILL_PREFERENCES_COLLECTION = "fill_preferences";
/** The id of the one record. Fixed forever. */
export const FILL_PREFERENCES_ID = "5e1f0000-0000-4000-8000-000000000003";
/** More meals than a day has is a mistake, not a preference. */
export const FILL_PREFERENCES_MAX_MEALS = 12;
export const FILL_SHARE_MIN = 1;
export const FILL_SHARE_MAX = 100;
const LABEL_MAX = 40;

export type FillPreferences = Readonly<{
  /** Percent of the day by meal label; absent meals keep the shares of the plan and the defaults. */
  shares: Readonly<Record<string, number>>;
  /** True: the filling does not prefer what is in the pantry. Absent (never false): the pantry is preferred. */
  ignorePantry?: true;
  /** Meals the filling leaves empty (the person does not eat them or fills them by hand). Absent: every meal is filled. */
  skippedMeals?: readonly string[];
  /** The most consecutive days a food or recipe may be proposed (1..7). Absent: the filling's own default. */
  maxConsecutiveDays?: number;
}>;
export const FILL_CONSECUTIVE_DAYS_MAX = 7;

export const FillPreferencesDataSchema = z.object({
  shares: z.record(z.string(), z.number()).optional(),
  ignorePantry: z.boolean().optional(),
  skippedMeals: z.array(z.string()).optional(),
  maxConsecutiveDays: z.number().optional(),
});

/** Reads and checks preferences from record data or from what a form collected: the same schema guards both directions. */
export function fillPreferencesFromData(data: unknown): Result<FillPreferences, string> {
  const parsed = parseWith(FillPreferencesDataSchema, data);
  if (!parsed.ok) return parsed;
  const shares: Record<string, number> = {};
  const entries = Object.entries(parsed.value.shares ?? {});
  if (entries.length > FILL_PREFERENCES_MAX_MEALS) return err(`shares: at most ${String(FILL_PREFERENCES_MAX_MEALS)} meals`);
  for (const [label, share] of entries) {
    const name = label.trim();
    if (name === "" || name === "__proto__" || name.length > LABEL_MAX) return err("shares: invalid meal name");
    if (!Number.isFinite(share) || share < FILL_SHARE_MIN || share > FILL_SHARE_MAX) return err(`shares.${name}: must be between ${String(FILL_SHARE_MIN)} and ${String(FILL_SHARE_MAX)}`);
    if (Object.hasOwn(shares, name)) return err(`shares.${name}: duplicate meal`);
    shares[name] = share;
  }
  const skipped: string[] = [];
  for (const label of parsed.value.skippedMeals ?? []) {
    const name = label.trim();
    if (name === "" || name === "__proto__" || name.length > LABEL_MAX) return err("skippedMeals: invalid meal name");
    if (skipped.includes(name)) return err(`skippedMeals.${name}: duplicate meal`);
    skipped.push(name);
  }
  if (skipped.length > FILL_PREFERENCES_MAX_MEALS) return err(`skippedMeals: at most ${String(FILL_PREFERENCES_MAX_MEALS)} meals`);
  const days = parsed.value.maxConsecutiveDays;
  if (days !== undefined && (!Number.isInteger(days) || days < 1 || days > FILL_CONSECUTIVE_DAYS_MAX)) return err(`maxConsecutiveDays: a whole number between 1 and ${String(FILL_CONSECUTIVE_DAYS_MAX)}`);
  return ok({ shares, ...(parsed.value.ignorePantry === true ? { ignorePantry: true as const } : {}), ...(skipped.length === 0 ? {} : { skippedMeals: skipped }), ...(days === undefined ? {} : { maxConsecutiveDays: days }) });
}

/** The data of the record: only the meals that have a share (an unset meal is absent, never 0). */
export function fillPreferencesToData(preferences: FillPreferences): Json {
  return {
    shares: { ...preferences.shares },
    ...(preferences.ignorePantry === true ? { ignorePantry: true } : {}),
    ...(preferences.skippedMeals === undefined || preferences.skippedMeals.length === 0 ? {} : { skippedMeals: [...preferences.skippedMeals] }),
    ...(preferences.maxConsecutiveDays === undefined ? {} : { maxConsecutiveDays: preferences.maxConsecutiveDays }),
  };
}

/** True when nothing is chosen: such a record is deleted rather than stored. */
export function isFillPreferencesEmpty(p: FillPreferences): boolean {
  return Object.keys(p.shares).length === 0 && p.ignorePantry !== true && (p.skippedMeals?.length ?? 0) === 0 && p.maxConsecutiveDays === undefined;
}

export type FillPreferencesLookup =
  | { readonly status: "missing" }
  | { readonly status: "invalid"; readonly reason: string }
  | { readonly status: "ok"; readonly preferences: FillPreferences };

/**
 * The preferences among the records of the store: the live record under the fixed id. A deleted one is `missing`; one the schema
 * refuses is `invalid` with its one-line reason (it stays in the store, nothing is rewritten).
 */
export function findFillPreferences(records: readonly StoredRecord[]): FillPreferencesLookup {
  const record = records.find((r) => r.collection === FILL_PREFERENCES_COLLECTION && r.id === FILL_PREFERENCES_ID);
  if (record === undefined || record.deleted) return { status: "missing" };
  const read = fillPreferencesFromData(record.data);
  return read.ok ? { status: "ok", preferences: read.value } : { status: "invalid", reason: read.error };
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const FILL_PREFERENCES_COLLECTION_SCHEMAS: CollectionSchemas = {
  [FILL_PREFERENCES_COLLECTION]: viaFactory(fillPreferencesFromData),
};
