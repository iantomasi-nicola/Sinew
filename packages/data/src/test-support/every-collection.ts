import type { StoredRecord } from "../record";
import { stamp, uuid } from "./fixtures";
import { ALL_COLLECTION_NAMES } from "./collections";

/**
 * Collections owned by the web app (no bridge in this package) that still travel as ordinary records, so backup,
 * restore and sync must carry them too. A new one is added here by whoever adds it to the app.
 */
export const WEB_OWNED_COLLECTION_NAMES: readonly string[] = ["checkin_skips"];

/**
 * Collections whose feature was removed but whose records an old backup or another device may still hold (the race module,
 * removed 24/12/2026: `race_goals`). They have NO schema and NO screen, so the data layer carries them as opaque records:
 * backup, restore, sync and import keep them untouched, and nothing reads them.
 */
export const RETIRED_COLLECTION_NAMES: readonly string[] = ["race_goals"];

/** Every collection a user can have data in, sorted. */
export const EVERY_COLLECTION_NAMES: readonly string[] = [...ALL_COLLECTION_NAMES, ...WEB_OWNED_COLLECTION_NAMES, ...RETIRED_COLLECTION_NAMES].sort();

const FOOD = uuid(1);
const RECIPE = uuid(10);
const per100 = { kcal: 372, protein: 13.5, carbs: 60, fat: 7, fibre: null, sugars: null, saturated: null, salt: null };

/**
 * One valid, SYNTHETIC record for every collection, plus the variants that were added late and are easy to forget:
 * a weigh-in from the scale, a plan item of kind "free", a tombstone. Valid means it passes the schema of its collection.
 */
export function everyCollectionRecords(): StoredRecord[] {
  let n = 0;
  const live = (collection: string, id: string, data: unknown): StoredRecord => {
    n += 1;
    return { collection, id, data: data as StoredRecord["data"], hlc: stamp(1_700_000_000_000 + n), deleted: false };
  };
  const rows: StoredRecord[] = [
    live("foods", FOOD, { id: FOOD, name: "Oats", basis: "g", per100, source: "user", packSize: { amount: 500, unit: "g" }, role: "C", portion: { min: { amount: 40, unit: "g" }, max: { amount: 100, unit: "g" } } }),
    live("recipes", RECIPE, { id: RECIPE, name: "Porridge", servings: 2, ingredients: [{ foodId: FOOD, quantity: { amount: 80, unit: "g" } }], role: "C", portion: { min: 1, max: 2 } }),
    live("plan_items", uuid(20), { id: uuid(20), day: "2026-10-02", slot: "breakfast", ref: { kind: "recipe", recipeId: RECIPE, servings: 1 } }),
    live("plan_items", uuid(21), { id: uuid(21), day: "2026-10-02", slot: "dinner", ref: { kind: "free", free: { kcal: 800, protein: 12, carbs: null, fat: null, source: "estimated", label: "Pizza" } } }),
    live("planned_consumption", uuid(22), { id: uuid(22), foodId: FOOD, day: "2026-10-01", quantity: { amount: 80, unit: "g" } }),
    live("meal_log", uuid(23), { id: uuid(23), day: "2026-10-01", slot: "snack", ref: { kind: "food", foodId: FOOD, quantity: { amount: 40, unit: "g" } } }),
    live("stock_movements", uuid(30), { id: uuid(30), foodId: FOOD, day: "2026-09-30", kind: "purchase", quantity: { amount: 500, unit: "g" }, paid: { minor: 199, currency: "EUR" } }),
    live("weigh_ins", uuid(40), { id: uuid(40), day: "2026-10-01", weightKg: 72.4, source: "manual" }),
    live("weigh_ins", uuid(41), { id: uuid(41), day: "2026-10-02", weightKg: 72.1, bodyFatPercent: 14.2, source: "scale", note: "after waking" }),
    live("goals", uuid(42), { id: uuid(42), kind: "weight", direction: "decrease", target: 70, unit: "kg", startValue: 72.4, startDay: "2026-10-01" }),
    live("planned_workouts", uuid(43), { id: uuid(43), day: "2026-10-03", title: "Long run", sport: "run", script: "60m z2", source: "local", sync: "local-only" }),
    live("activities", uuid(44), { id: uuid(44), source: "manual", sport: "run", day: "2026-10-03", startMinute: 425, durationSeconds: 3600, distanceMeters: 10000 }),
    live("activities", uuid(120), { id: uuid(120), source: "intervals", sport: "running", day: "2026-10-04", durationSeconds: 3000, distanceMeters: 10000, externalId: "i1", name: "Morning run", edits: { distanceMeters: { imported: 10200, incoming: null } } }),
    live("removed_activities", uuid(121), { id: uuid(121), removedAt: 1_700_000_000_000, session: { id: uuid(121), source: "intervals", sport: "running", day: "2026-10-05", durationSeconds: 1800, externalId: "i2" } }),
    live("workout_sessions", uuid(45), {
      id: uuid(45),
      title: "Pull day",
      startedAtMs: 1_700_000_000_000,
      finishedAtMs: 1_700_000_600_000,
      activeSeconds: 600,
      totalSeconds: 600,
      pausedSeconds: 0,
      restSeconds: 0,
      pauses: [],
      closeReason: "completed",
      sets: [{ phase: { index: 0, kind: "set", label: "Pull-up" }, outcome: "done", result: { reps: 8, loadKg: 10 } }],
      counts: { done: 1, skipped: 0, partial: 0, notDone: 0 },
    }),
    live("food_prices", uuid(46), { id: uuid(46), foodId: FOOD, money: { minor: 5, currency: "EUR" }, per: { amount: 1, unit: "kg" }, source: "user", asOf: "2026-10-01", confirmed: true }),
    live("shopping_extras", uuid(47), { id: uuid(47), name: "Soap", expectedPrice: { minor: 250, currency: "EUR" } }),
    live("extra_purchases", uuid(48), { id: uuid(48), extraId: uuid(47), day: "2026-10-03", paid: { minor: 260, currency: "EUR" } }),
    live("week_templates", uuid(49), { id: uuid(49), name: "Base week", entries: [{ offset: 0, slot: "breakfast", ref: { kind: "recipe", recipeId: RECIPE, servings: 1 } }] }),
    live("daily_wellness", uuid(50), { id: uuid(50), day: "2026-10-02", restingHeartRate: { value: 52, source: "user" }, note: "slept well" }),
    live("daily_steps", uuid(51), { id: uuid(51), day: "2026-10-01", steps: 8123 }),
    live("personal_records", uuid(52), { id: uuid(52), kind: "max-reps", subject: "Pull-up", value: 12, unit: "reps", day: "2026-10-02" }),
    live("record_dismissals", uuid(53), { id: uuid(53), subject: "Pull-up", kind: "max-reps", value: 12 }),
    live("race_goals", uuid(54), { id: uuid(54), name: "Test 10k", day: "2026-11-29", distanceMeters: 10000, targetSeconds: 2700, futureField: { kept: true } }),
    live("body_measurements", uuid(55), { id: uuid(55), day: "2026-10-01", site: "waist", valueCm: 80.5 }),
    live("progress_photos", uuid(56), { id: uuid(56), day: "2026-10-01", view: "front", path: "progress/a.webp", bytes: 1200, updatedAt: 1 }),
    live("nutrition_targets", "5e1f0000-0000-4000-8000-000000000002", { kcal: { min: 2000, max: 2400 }, protein: { min: 140 }, kcalSource: "derived" }),
    live("spending_settings", "5e1f0000-0000-4000-8000-000000000004", { every: "month", amount: { minor: 30000, currency: "EUR" } }),
    live("food_micros", uuid(61), { foodId: uuid(1), per100: { calcium: { value: 120, source: "label" } } }),
    live("food_marks", uuid(1), { kind: "food", mark: "favourite" }),
    live("fill_preferences", "5e1f0000-0000-4000-8000-000000000003", { shares: { Colazione: 30, Pranzo: 40, Cena: 30 } }),
    live("profile", uuid(57), { sex: "female", declaredAge: { years: 31, on: "2026-10-01" }, heightCm: 167.5, heightProvenance: "measured", energyOffsetKcal: 0 }),
    live("meal_times", "5e1f0000-0000-4000-8000-000000000007", { b: "07:00", l: "13:00", d: "20:00", bed: "23:00" }),
    live("supplements", uuid(60), { id: uuid(60), name: "Creatine", dose: "5 g", times: ["08:00", "~l+"], days: [], withFood: true, active: true, stock: 40, since: "2026-09-01" }),
    live("supplement_intakes", uuid(61), { id: uuid(61), supplementId: uuid(60), day: "2026-10-01", slot: "08:00", takenAt: "08:05" }),
    live("custom_exercises", uuid(64), { id: uuid(64), name: "Ring row", equipment: "rings", muscles: ["back", "arms"], note: "feet forward" }),
    live("journal_entries", uuid(63), { id: uuid(63), day: "2026-10-02", time: "21:15", text: "Gambe pesanti dopo le ripetute", tags: ["corsa", "recupero"] }),
    live("script_references", "5e1f0000-0000-4000-8000-000000000005", { paceSecondsPerKm: 300, ftpWatts: 250, defaultRestSeconds: 90 }),
    live("run_tests", uuid(68), { id: uuid(68), day: "2026-10-04", kind: "5k", durationSeconds: 1290 }),
    live("soreness_days", uuid(64), { id: uuid(64), day: "2026-10-02", groups: { quadriceps: 2, calves: 1 } }),
    live("gear_items", uuid(65), { id: uuid(65), name: "Pegasus 41", kind: "shoes", sports: ["running"], startMeters: 120000, startSeconds: 0, limitMeters: 700000, since: "2026-01-10" }),
    live("gear_uses", uuid(66), { id: uuid(66), activityId: uuid(67), gearId: uuid(65) }),
    live("recurring_meals", uuid(63), { id: uuid(63), name: "Work breakfast", slot: "breakfast", weekdays: [0, 2], refs: [{ kind: "recipe", recipeId: RECIPE, servings: 1 }], paused: false, skipped: ["2026-10-05"] }),
    live("session_efforts", uuid(44), { id: uuid(44), rpe: 6 }),
    live("health_measurements", uuid(70), { id: uuid(70), day: "2026-10-02", kind: "labs", note: "a digiuno", attachment: "Referto sintetico", results: [{ name: "PCR", value: 0.5, bound: "below", unit: "mg/L", range: { high: 5 } }] }),
    live("checkin_skips", uuid(58), { day: "2026-10-04" }),
    live("scale_measurements", uuid(62), { id: uuid(62), day: "2026-10-01", minuteOfDay: 430, weightKg: 70.3, impedance50kHzOhm: 512.3, impedance250kHzOhm: 401.1, standard: true, provenance: "measured" }),
    live("body_composition_settings", "5e1f0000-0000-4000-8000-0000000000bc", { version: 3, estimateEnabled: true }),
    live("body_composition_references", "5e1f0000-0000-4000-8000-0000000000b2", { id: "5e1f0000-0000-4000-8000-0000000000b2", day: "2026-09-30", bodyFatPercent: 14.5, source: "dxa" }),
    live("body_composition_references", "5e1f0000-0000-4000-8000-0000000000b3", { id: "5e1f0000-0000-4000-8000-0000000000b3", day: "2026-10-05", bodyFatPercent: 16.2, source: "xiaomi_app" }),
  ];
  const tombstone: StoredRecord = { collection: "meal_log", id: uuid(59), data: null, hlc: stamp(1_700_000_000_900), deleted: true };
  return [...rows, tombstone];
}
