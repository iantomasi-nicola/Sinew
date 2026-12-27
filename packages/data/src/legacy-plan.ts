import type { Result } from "@sinew/domain";
import { activityFromData, dailyStepsFromData } from "./activity-records";
import { foodFromData, movementFromData, planItemFromData, recipeFromData } from "./domain-records";
import { toJson, type Json } from "./json";
import { legacyRecordId } from "./legacy-ids";
import { sorenessDayFromData } from "./lifestyle-records";
import type { LegacyPhotoSource } from "./legacy-photos";
import { bodyMeasurementFromData } from "./measure-records";
import { nutritionTargetsFromData } from "./nutrition-targets-records";
import { foodPriceFromData, shoppingExtraFromData } from "./price-records";
import { profileFromData } from "./profile-records";
import { personalRecordFromData, recordDismissalFromData } from "./record-records";
import { supplementFromData, supplementIntakeFromData } from "./supplement-records";
import { goalFromData, mealLogFromData, plannedWorkoutFromData, weighInFromData } from "./training-records";
import { dailyWellnessFromData } from "./wellness-records";

/** The Sinew collections the importer writes. Every one of them has a bridge in `domain-records`, `training-records` or one of the bridges next to them. */
export const LEGACY_TARGET_COLLECTIONS = [
  "foods", "recipes", "plan_items", "meal_log", "stock_movements", "weigh_ins", "goals", "planned_workouts",
  "food_prices", "shopping_extras", "body_measurements", "activities", "personal_records", "record_dismissals", "daily_wellness", "profile", "nutrition_targets", "supplements", "supplement_intakes", "daily_steps", "soreness_days",
] as const;
export type LegacyTargetCollection = (typeof LEGACY_TARGET_COLLECTIONS)[number];

/** The bridge reader of each target collection: what the store will accept. */
export const LEGACY_TARGET_READERS: Readonly<Record<LegacyTargetCollection, (data: unknown) => Result<unknown, string>>> = {
  foods: foodFromData,
  recipes: recipeFromData,
  plan_items: planItemFromData,
  meal_log: mealLogFromData,
  stock_movements: movementFromData,
  weigh_ins: weighInFromData,
  goals: goalFromData,
  planned_workouts: plannedWorkoutFromData,
  food_prices: foodPriceFromData,
  shopping_extras: shoppingExtraFromData,
  body_measurements: bodyMeasurementFromData,
  activities: activityFromData,
  personal_records: personalRecordFromData,
  record_dismissals: recordDismissalFromData,
  daily_wellness: dailyWellnessFromData,
  profile: profileFromData,
  nutrition_targets: nutritionTargetsFromData,
  supplements: supplementFromData,
  supplement_intakes: supplementIntakeFromData,
  daily_steps: dailyStepsFromData,
  soreness_days: sorenessDayFromData,
};

/** A record to create: `data` was produced by the collection's `*ToData` from a value made by the domain factory. */
export interface LegacyRecord {
  readonly collection: LegacyTargetCollection;
  readonly id: string;
  readonly data: Json;
  /** Where it comes from in the old state, e.g. `foods/t-rice` or `days/2026-10-01/lunch/it-3`. */
  readonly legacyPath: string;
}

/** A row that could not be mapped: kept whole, with its original payload, and why in one line. */
export interface LegacyQuarantined {
  readonly path: string;
  readonly reason: string;
  readonly payload: Json;
}

/** Something left out on purpose, with the reason: a user decision, a bin entry, interface state. */
export interface LegacyNote {
  readonly path: string;
  readonly reason: string;
}

export interface LegacyWarning {
  readonly path: string;
  readonly message: string;
}

/** A field of a mapped row that has no place in the new model (it stays in the file, it is not imported). */
export interface LegacyUnmappedField {
  readonly part: string;
  readonly field: string;
  readonly count: number;
}

/**
 * Collects the outcome while the parts are read. Each legacy path ends up in exactly one place:
 * a record, the quarantine, the discarded list or the skipped list (warnings come on top).
 */
export class LegacyPlanBuilder {
  readonly records: LegacyRecord[] = [];
  readonly quarantine: LegacyQuarantined[] = [];
  readonly discarded: LegacyNote[] = [];
  readonly skipped: LegacyNote[] = [];
  readonly warnings: LegacyWarning[] = [];
  /** Progress photos to turn into thumbnails (needs a browser): they are not records yet. */
  readonly photos: LegacyPhotoSource[] = [];
  private readonly unmapped = new Map<string, Map<string, number>>();
  private readonly seen = new Set<string>();

  /** The id a legacy path gets in a collection, before the record exists (records refer to each other). */
  idFor(collection: LegacyTargetCollection, legacyPath: string): string {
    return legacyRecordId(collection, legacyPath);
  }

  /**
   * Adds a record after reading its data back through the collection's bridge, the same gate the store
   * uses. It cannot fail for data made by a domain factory and `*ToData`; if it ever did, the row goes
   * to quarantine instead of producing a record the store would refuse. Returns whether it was added.
   * `id` is given only when the record must share the id another importer gives the same thing (an intervals.icu activity).
   */
  add(collection: LegacyTargetCollection, legacyPath: string, data: Json, original: unknown, id?: string): boolean {
    const read = LEGACY_TARGET_READERS[collection](data);
    if (!read.ok) {
      this.quarantined(legacyPath, `${collection}: ${read.error}`, original);
      return false;
    }
    const recordId = id ?? legacyRecordId(collection, legacyPath);
    const key = `${collection}\u0000${recordId}`;
    if (!this.seen.has(key)) {
      this.seen.add(key);
      this.records.push({ collection, id: recordId, data, legacyPath });
    }
    return true;
  }

  addPhoto(photo: LegacyPhotoSource): void {
    this.photos.push(photo);
  }

  /** Whether a record with this id is already planned in the collection. */
  has(collection: LegacyTargetCollection, id: string): boolean {
    return this.seen.has(`${collection}\u0000${id}`);
  }

  quarantined(path: string, reason: string, payload: unknown): void {
    this.quarantine.push({ path, reason, payload: toJson(payload) });
  }

  discard(path: string, reason: string): void {
    this.discarded.push({ path, reason });
  }

  skip(path: string, reason: string): void {
    this.skipped.push({ path, reason });
  }

  warn(path: string, message: string): void {
    this.warnings.push({ path, message });
  }

  /** Counts the fields of `row` that are neither read nor known to be dropped on purpose. */
  unmappedFields(part: string, row: Readonly<Record<string, unknown>>, read: ReadonlySet<string>): void {
    for (const key of Object.keys(row)) {
      if (read.has(key)) continue;
      const fields = this.unmapped.get(part) ?? new Map<string, number>();
      fields.set(key, (fields.get(key) ?? 0) + 1);
      this.unmapped.set(part, fields);
    }
  }

  unmappedList(): readonly LegacyUnmappedField[] {
    return [...this.unmapped.entries()]
      .flatMap(([part, fields]) => [...fields.entries()].map(([name, count]) => ({ part, field: name, count })))
      .sort((a, b) => (a.part === b.part ? (a.field < b.field ? -1 : 1) : a.part < b.part ? -1 : 1));
  }

  count(collection: LegacyTargetCollection): number {
    return this.records.filter((r) => r.collection === collection).length;
  }
}
