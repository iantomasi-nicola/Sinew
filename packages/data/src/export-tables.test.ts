import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { EXPORT_COLLECTIONS, EXPORT_EXCLUDED_COLLECTIONS, EXPORT_TABLES, exportTables, toCsv, type Cell, type CsvOptions, type ExportOptions, type ExportTable } from "./export-tables";
import type { StoredRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
import { stamp, uuid } from "./test-support/fixtures";

// Synthetic data only.
const live = (collection: string, n: number, data: unknown): StoredRecord => ({ collection, id: uuid(n), data: data as StoredRecord["data"], hlc: stamp(n), deleted: false });
const dead = (collection: string, n: number): StoredRecord => ({ collection, id: uuid(n), data: null, hlc: stamp(n), deleted: true });

const options: ExportOptions = { header: (table, column) => `${table}.${column}` };
const withIds: ExportOptions = { ...options, includeIds: true };
const SEMI: CsvOptions = { delimiter: ";", decimal: "," };
const COMMA: CsvOptions = { delimiter: ",", decimal: "." };

const T = (value: string): Cell => ({ kind: "text", value });
const N = (value: string): Cell => ({ kind: "number", value });

const table = (result: ReturnType<typeof exportTables>, name: string): ExportTable => {
  const found = result.tables.find((t) => t.name === name);
  if (found === undefined) throw new Error(`no table ${name}`);
  return found;
};
const column = (t: ExportTable, key: string): readonly Cell[] => {
  const index = t.columns.findIndex((c) => c.key === key);
  if (index < 0) throw new Error(`no column ${key}`);
  return t.rows.map((row) => row[index] ?? null);
};

const per100 = (kcal: number | null, protein: number | null) => ({ kcal, protein, carbs: 0, fat: null, fibre: null, sugars: null, saturated: null, salt: null });
const FOOD_A = uuid(1);
const FOOD_B = uuid(2);
const RECIPE = uuid(10);

const fixture = (): StoredRecord[] => [
  live("foods", 1, { id: FOOD_A, name: "Oats", basis: "g", per100: per100(372, 13.5), source: "user", packSize: { amount: 500, unit: "g" } }),
  live("foods", 2, { id: FOOD_B, name: "banana", brand: "Farm", basis: "g", per100: per100(89, null), source: "user", pieceSize: { amount: 120, unit: "g" }, nutriScore: { grade: "b", source: "user" }, role: "R", portion: { min: { amount: 1, unit: "piece" }, max: { amount: 2, unit: "piece" } } }),
  live("recipes", 10, { id: RECIPE, name: "Porridge", servings: 2, ingredients: [{ foodId: FOOD_A, quantity: { amount: 80, unit: "g" } }, { foodId: FOOD_B, quantity: { amount: 1, unit: "piece" } }], role: "C", portion: { min: 1, max: 1.5 } }),
  live("plan_items", 20, { id: uuid(20), day: "2026-10-02", slot: "breakfast", ref: { kind: "recipe", recipeId: RECIPE, servings: 1 } }),
  live("plan_items", 21, { id: uuid(21), day: "2026-10-01", slot: "snack", ref: { kind: "food", foodId: FOOD_B, quantity: { amount: 1, unit: "piece" } } }),
  live("planned_consumption", 22, { id: uuid(22), foodId: FOOD_A, day: "2026-10-01", quantity: { amount: 80, unit: "g" } }),
  live("meal_log", 23, { id: uuid(23), day: "2026-10-01", slot: "snack", ref: { kind: "food", foodId: FOOD_B, quantity: { amount: 1, unit: "piece" } } }),
  live("meal_log", 24, { id: uuid(24), day: "2026-10-01", slot: "dinner", free: { kcal: 640, protein: 25, source: "estimated", label: "pizza" } }),
  live("stock_movements", 30, { id: uuid(30), foodId: FOOD_A, day: "2026-09-30", kind: "purchase", quantity: { amount: 500, unit: "g" }, paid: { minor: 199, currency: "EUR" } }),
  live("stock_movements", 31, { id: uuid(31), foodId: FOOD_A, day: "2026-09-30", kind: "reversal", reverses: uuid(30) }),
  live("weigh_ins", 40, { id: uuid(40), day: "2026-10-01", weightKg: 72.4, source: "manual" }),
  live("goals", 41, { id: uuid(41), kind: "weight", direction: "decrease", target: 70, unit: "kg", startValue: 72.4, startDay: "2026-10-01" }),
  live("planned_workouts", 42, { id: uuid(42), day: "2026-10-03", title: "Long run", sport: "run", script: "60m z2", source: "local", sync: "local-only" }),
  live("activities", 43, { id: uuid(43), source: "manual", sport: "run", day: "2026-10-03", startMinute: 425, durationSeconds: 3600, distanceMeters: 10000 }),
  live("workout_sessions", 44, {
    id: uuid(44),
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
  live("food_prices", 45, { id: uuid(45), foodId: FOOD_A, money: { minor: 5, currency: "EUR" }, per: { amount: 1, unit: "kg" }, source: "user", asOf: "2026-10-01", confirmed: true }),
  live("shopping_extras", 46, { id: uuid(46), name: "Soap", expectedPrice: { minor: 250, currency: "EUR" } }),
  live("extra_purchases", 53, { id: uuid(53), extraId: uuid(46), day: "2026-10-03", paid: { minor: 260, currency: "EUR" } }),
  live("week_templates", 47, { id: uuid(47), name: "Base week", entries: [{ offset: 0, slot: "breakfast", ref: { kind: "recipe", recipeId: RECIPE, servings: 1 } }] }),
  live("recurring_meals", 77, { id: uuid(77), name: "Work breakfast", slot: "breakfast", weekdays: [0, 2], refs: [{ kind: "recipe", recipeId: RECIPE, servings: 1 }] }),
  live("daily_wellness", 50, { id: uuid(50), day: "2026-10-02", restingHeartRate: { value: 52, source: "user" }, note: "slept well" }),
  live("personal_records", 49, { id: uuid(49), kind: "max-reps", subject: "Pull-up", value: 12, unit: "reps", day: "2026-10-02" }),
  live("body_measurements", 48, { id: uuid(48), day: "2026-10-01", site: "waist", valueCm: 80.5 }),
  live("progress_photos", 49, { id: uuid(49), day: "2026-10-01", view: "front", path: "progress/a.webp", bytes: 1200, updatedAt: 1 }),
  live("supplements", 55, { id: uuid(55), name: "Creatine", dose: "5 g", times: ["08:00", "~l+"], days: [0, 2], stock: 40, withFood: true, active: true, since: "2026-09-01" }),
  live("supplement_intakes", 56, { id: uuid(56), supplementId: uuid(55), day: "2026-10-01", slot: "08:00", takenAt: "08:05" }),
  live("custom_exercises", 62, { id: uuid(62), name: "Ring row", equipment: "rings", muscles: ["back", "arms"], note: "feet forward" }),
  live("journal_entries", 59, { id: uuid(59), day: "2026-10-02", time: "21:15", text: "Gambe pesanti", tags: ["corsa"] }),
  live("run_tests", 68, { id: uuid(68), day: "2026-10-04", kind: "5k", durationSeconds: 1290 }),
  live("soreness_days", 60, { id: uuid(60), day: "2026-10-02", groups: { quadriceps: 2 } }),
  live("health_measurements", 70, { id: uuid(70), day: "2026-10-02", kind: "pressure", systolic: 121, diastolic: 78 }),
  live("health_measurements", 71, { id: uuid(71), day: "2026-10-02", kind: "glucose", value: 91, unit: "mg/dL", moment: "fasting" }),
  live("health_measurements", 72, { id: uuid(72), day: "2026-10-02", kind: "labs", results: [{ name: "PCR", value: 0.5, bound: "below", unit: "mg/L", range: { high: 5 } }] }),
  live("session_efforts", 43, { id: uuid(43), rpe: 6 }),
  live("gear_items", 65, { id: uuid(65), name: "Pegasus 41", kind: "shoes", sports: ["running"], startMeters: 120000, limitMeters: 700000 }),
  live("gear_uses", 66, { id: uuid(66), activityId: uuid(67), gearId: uuid(65) }),
  live("removed_activities", 78, { id: uuid(78), removedAt: 1_759_312_800_000, session: { id: uuid(78), source: "intervals", sport: "running", day: "2026-10-01", durationSeconds: 1800, externalId: "i78" } }),
  live("daily_steps", 49, { id: uuid(49), day: "2026-10-01", steps: 8123 }),
  live("spending_settings", 60, { every: "week", amount: { minor: 8050, currency: "EUR" } }),
  live("food_micros", 61, { foodId: FOOD_A, per100: { vitaminD: { value: 1.3, source: "reference" }, calcium: { value: 0, source: "label" } } }),
  live("food_marks", 1, { kind: "food", mark: "excluded" }),
  live("fill_preferences", 54, { shares: { Pranzo: 40, Colazione: 30 }, ignorePantry: true, skippedMeals: ["Spuntino"], maxConsecutiveDays: 2 }),
  live("meal_times", 63, { b: "07:00", l: "13:00", d: "20:00", bed: "23:00" }),
  live("script_references", 62, { paceSecondsPerKm: 300, ftpWatts: 250 }),
  live("nutrition_targets", 52, { kcal: { min: 2000, max: 2400 }, protein: { min: 140 }, kcalSource: "derived" }),
  live("profile", 51, { sex: "female", declaredAge: { years: 31, on: "2026-10-01" }, heightCm: 167.5, heightProvenance: "measured", energyOffsetKcal: 0 }),
  live("scale_measurements", 57, { id: uuid(57), day: "2026-10-01", minuteOfDay: 430, weightKg: 70.3, impedance50kHzOhm: 512.3, impedance250kHzOhm: 401.1, standard: true, provenance: "measured" }),
  live("body_composition_references", 56, { id: uuid(56), day: "2026-10-12", bodyFatPercent: 15.1, source: "skinfold" }),
  live("body_composition_settings", 58, { version: 2, estimateEnabled: true, references: [{ id: "5e1f0000-0000-4000-8000-0000000000b2", day: "2026-09-30", bodyFatPercent: 14.5, source: "dxa" }, { id: "5e1f0000-0000-4000-8000-0000000000b3", day: "2026-10-05", bodyFatPercent: 16.2, source: "xiaomi_app" }] }),
];

describe("exportTables: coverage", () => {
  it("has tables for exactly the collections of the domain", () => {
    expect([...EXPORT_COLLECTIONS, ...EXPORT_EXCLUDED_COLLECTIONS].sort()).toEqual(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS).sort());
  });

  it("exports every fixture record with no skip, in the announced table order", () => {
    const result = exportTables(fixture(), options);
    expect(result.skipped).toEqual([]);
    expect(result.tables.map((t) => t.name)).toEqual(EXPORT_TABLES);
    for (const t of result.tables) expect(t.rows.length, t.name).toBeGreaterThan(0);
  });
});

describe("exportTables: examples by hand", () => {
  const result = exportTables(fixture(), options);

  it("foods: nutrients per 100 with unit, unknown is empty and a true zero stays 0, sorted without regard to case", () => {
    const foods = table(result, "foods");
    expect(column(foods, "name")).toEqual([T("banana"), T("Oats")]);
    expect(column(foods, "basis")).toEqual([T("g"), T("g")]);
    expect(column(foods, "kcal")).toEqual([N("89"), N("372")]);
    expect(column(foods, "protein")).toEqual([null, N("13.5")]);
    expect(column(foods, "carbs")).toEqual([N("0"), N("0")]);
    expect(column(foods, "fat")).toEqual([null, null]);
    expect(foods.columns.find((c) => c.key === "kcal")?.unit).toBe("kcal");
    expect(foods.columns.find((c) => c.key === "protein")?.unit).toBe("g");
    expect(column(foods, "packAmount")).toEqual([null, N("500")]);
    expect(column(foods, "nutriScore")).toEqual([T("b"), null]);
    expect(column(foods, "pieceUnit")).toEqual([T("g"), null]);
    expect(column(foods, "role")).toEqual([T("R"), null]);
    expect(column(foods, "portionMax")).toEqual([N("2"), null]);
    expect(column(foods, "portionUnit")).toEqual([T("piece"), null]);
  });

  it("profile: one row, unknown is empty (not 0), a chosen 0 stays 0, units on the columns", () => {
    const profile = table(result, "profile");
    expect(column(profile, "sex")).toEqual([T("female")]);
    expect(column(profile, "birthDate")).toEqual([null]);
    expect(column(profile, "declaredAge")).toEqual([N("31")]);
    expect(column(profile, "declaredAgeOn")).toEqual([T("2026-10-01")]);
    expect(column(profile, "heightCm")).toEqual([N("167.5")]);
    expect(column(profile, "heightProvenance")).toEqual([T("measured")]);
    expect(column(profile, "activityLevel")).toEqual([null]);
    expect(column(profile, "energyOffsetKcal")).toEqual([N("0")]);
    expect(profile.columns.find((c) => c.key === "heightCm")?.unit).toBe("cm");
  });

  it("meal log: free energy is a row of kind free with only the numbers given, unknown is empty", () => {
    const log = table(result, "meal_log");
    const row = column(log, "kind").findIndex((c) => c?.value === "free");
    expect(row).toBeGreaterThanOrEqual(0);
    expect(column(log, "item")[row]).toEqual(T("pizza"));
    expect(column(log, "freeKcal")[row]).toEqual(N("640"));
    expect(column(log, "freeProtein")[row]).toEqual(N("25"));
    expect(column(log, "freeCarbs")[row]).toBeNull();
    expect(column(log, "freeSource")[row]).toEqual(T("estimated"));
    expect(column(log, "freeKcal")[column(log, "kind").findIndex((c) => c?.value === "food")]).toBeNull();
  });

  it("nutrition targets: one row, a bound that is not set is empty (not 0), the source of the kcal limit is shown", () => {
    const targets = table(result, "nutrition_targets");
    expect(column(targets, "kcalMin")).toEqual([N("2000")]);
    expect(column(targets, "kcalMax")).toEqual([N("2400")]);
    expect(column(targets, "kcalSource")).toEqual([T("derived")]);
    expect(column(targets, "proteinMin")).toEqual([N("140")]);
    expect(column(targets, "proteinMax")).toEqual([null]);
    expect(column(targets, "fatMax")).toEqual([null]);
  });

  it("fill preferences: one row per meal with a chosen share, sorted by meal", () => {
    const shares = table(result, "fill_preferences");
    expect(column(shares, "meal")).toEqual([T("Colazione"), T("Pranzo")]);
    expect(column(shares, "sharePercent")).toEqual([N("30"), N("40")]);
  });

  it("fill preferences: the other choices, one row each, only those that are set", () => {
    const settings = table(result, "fill_preference_settings");
    expect(column(settings, "setting")).toEqual([T("ignorePantry"), T("maxConsecutiveDays"), T("skippedMeal")]);
    expect(column(settings, "value")).toEqual([T("true"), T("2"), T("Spuntino")]);
  });

  it("script references: one row per value that is set, with its unit", () => {
    const refs = table(result, "script_references");
    expect(column(refs, "reference")).toEqual([T("ftpWatts"), T("paceSecondsPerKm")]);
    expect(column(refs, "value")).toEqual([N("250"), N("300")]);
    expect(column(refs, "unit")).toEqual([T("W"), T("s/km")]);
  });

  it("micronutrients: one row per value with its unit and source, a true zero stays 0; the budget in decimal money", () => {
    const micros = table(result, "food_micros");
    expect(column(micros, "nutrient")).toEqual([T("calcium"), T("vitaminD")]);
    expect(column(micros, "per100")).toEqual([N("0"), N("1.3")]);
    expect(column(micros, "unit")).toEqual([T("mg"), T("µg")]);
    expect(column(micros, "source")).toEqual([T("label"), T("reference")]);
    expect(column(table(result, "spending_settings"), "amount")).toEqual([N("80.50")]);
  });

  it("headers come from the caller, never from the module", () => {
    const foods = table(result, "foods");
    expect(foods.columns.map((c) => c.header)).toEqual(foods.columns.map((c) => `foods.${c.key}`));
    const other = exportTables(fixture(), { header: () => "X" });
    expect(table(other, "foods").columns.every((c) => c.header === "X")).toBe(true);
  });

  it("recipes: one row per ingredient, in recipe order, with the food name", () => {
    const rows = table(result, "recipe_ingredients");
    expect(column(rows, "recipe")).toEqual([T("Porridge"), T("Porridge")]);
    expect(column(rows, "position")).toEqual([N("1"), N("2")]);
    expect(column(rows, "food")).toEqual([T("Oats"), T("banana")]);
    expect(column(rows, "amount")).toEqual([N("80"), N("1")]);
    expect(column(rows, "unit")).toEqual([T("g"), T("piece")]);
    expect(column(table(result, "recipes"), "ingredientCount")).toEqual([N("2")]);
    expect(column(table(result, "recipes"), "role")).toEqual([T("C")]);
    expect(column(table(result, "recipes"), "portionMin")).toEqual([N("1")]);
    expect(column(table(result, "recipes"), "portionMax")).toEqual([N("1.5")]);
  });

  it("plan items: sorted by day then slot, and the item is the name of the food or recipe", () => {
    const plan = table(result, "plan_items");
    expect(column(plan, "day")).toEqual([T("2026-10-01"), T("2026-10-02")]);
    expect(column(plan, "item")).toEqual([T("banana"), T("Porridge")]);
    expect(column(plan, "servings")).toEqual([null, N("1")]);
    expect(column(plan, "amount")).toEqual([N("1"), null]);
  });

  it("money comes from whole cents: 199 is 1.99, 5 is 0.05, with its currency", () => {
    const movements = table(result, "stock_movements");
    expect(column(movements, "kind")).toEqual([T("purchase"), T("reversal")]);
    expect(column(movements, "paid")).toEqual([N("1.99"), null]);
    expect(column(movements, "currency")).toEqual([T("EUR"), null]);
    expect(column(table(result, "food_prices"), "price")).toEqual([N("0.05")]);
    expect(column(table(result, "shopping_extras"), "expectedPrice")).toEqual([N("2.50")]);
  });

  it("money: exact for whole units and for the largest safe amount", () => {
    const price = (minor: number) => table(exportTables([live("shopping_extras", 1, { id: uuid(1), name: "x", expectedPrice: { minor, currency: "EUR" } })], options), "shopping_extras");
    expect(column(price(0), "expectedPrice")).toEqual([N("0.00")]);
    expect(column(price(100), "expectedPrice")).toEqual([N("1.00")]);
    expect(column(price(Number.MAX_SAFE_INTEGER), "expectedPrice")).toEqual([N("90071992547409.91")]);
  });

  it("dates are ISO, times are ISO instants in UTC and clock times", () => {
    expect(column(table(result, "weigh_ins"), "day")).toEqual([T("2026-10-01")]);
    const session = table(result, "workout_sessions");
    expect(column(session, "started")).toEqual([T("2023-11-14T22:13:20Z")]);
    expect(column(session, "finished")).toEqual([T("2023-11-14T22:23:20Z")]);
    expect(column(table(result, "activities"), "startTime")).toEqual([T("07:05")]);
    const epoch = table(exportTables([live("workout_sessions", 1, { id: uuid(1), startedAtMs: 0, finishedAtMs: 0, activeSeconds: 0, totalSeconds: 0, pausedSeconds: 0, restSeconds: 0, pauses: [], closeReason: "completed", sets: [], counts: { done: 0, skipped: 0, partial: 0, notDone: 0 } })], options), "workout_sessions");
    expect(column(epoch, "started")).toEqual([T("1970-01-01T00:00:00Z")]);
  });

  it("workout sets are rows of their own, with the result of each set", () => {
    const sets = table(result, "workout_sets");
    expect(column(sets, "label")).toEqual([T("Pull-up")]);
    expect(column(sets, "reps")).toEqual([N("8")]);
    expect(column(sets, "loadKg")).toEqual([N("10")]);
    expect(column(sets, "rpe")).toEqual([null]);
  });

  it("numbers never use an exponent", () => {
    const kcal = (n: number) => column(table(exportTables([live("foods", 1, { id: FOOD_A, name: "x", basis: "g", per100: per100(n, 1), source: "user" })], options), "foods"), "kcal");
    expect(kcal(1e-7)).toEqual([N("0.0000001")]);
    expect(kcal(1.5e-7)).toEqual([N("0.00000015")]);
    expect(kcal(123.456)).toEqual([N("123.456")]);
    expect(kcal(1.2345e-9)).toEqual([N("0.0000000012345")]);
  });
});

describe("exportTables: ids, tombstones, skipped", () => {
  it("shows no internal id by default and every id with the option", () => {
    const plain = exportTables(fixture(), options);
    const everything = plain.tables.flatMap((t) => t.rows.flat()).map((cell) => (cell === null ? "" : cell.value));
    expect(everything.some((v) => v.includes("00000000-0000-4000"))).toBe(false);
    expect(plain.tables.flatMap((t) => t.columns.map((c) => c.key)).some((k) => k === "id" || k.endsWith("Id") || k === "fulfilledBy" || k === "reverses")).toBe(false);
    const ids = exportTables(fixture(), withIds);
    expect(column(table(ids, "foods"), "id")).toEqual([T(FOOD_B), T(FOOD_A)]);
    expect(column(table(ids, "recipe_ingredients"), "foodId")).toEqual([T(FOOD_A), T(FOOD_B)]);
    expect(column(table(ids, "stock_movements"), "reverses")).toEqual([null, T(uuid(30))]);
  });

  it("a deleted record does not appear, and a name that points to it is empty", () => {
    const records = [...fixture().filter((r) => r.id !== FOOD_B), dead("foods", 2)];
    const result = exportTables(records, options);
    expect(column(table(result, "foods"), "name")).toEqual([T("Oats")]);
    expect(column(table(result, "recipe_ingredients"), "food")).toEqual([T("Oats"), null]);
    expect(result.skipped).toEqual([]);
  });

  it("a record the bridge refuses is skipped with a one-line reason and the rest is exported", () => {
    const bad = [
      live("foods", 90, { id: uuid(90), name: "", basis: "g", per100: per100(1, 1), source: "user" }),
      live("weigh_ins", 91, { id: uuid(91), day: "2026-02-30", weightKg: 70, source: "manual" }),
      live("daily_steps", 92, "not an object"),
    ];
    const result = exportTables([...fixture(), ...bad], options);
    expect(result.skipped.map((s) => [s.collection, s.id]).sort()).toEqual([["daily_steps", uuid(92)], ["foods", uuid(90)], ["weigh_ins", uuid(91)]]);
    for (const s of result.skipped) {
      expect(s.reason.length).toBeGreaterThan(0);
      expect(s.reason).not.toMatch(/[\r\n]/);
    }
    expect(table(result, "foods").rows).toHaveLength(2);
    expect(table(result, "weigh_ins").rows).toHaveLength(1);
  });

  it("ignores collections without a table", () => {
    const result = exportTables([live("off_cache", 1, { anything: true }), live("legacy_marks", 2, 5)], options);
    expect(result.skipped).toEqual([]);
    expect(result.tables.every((t) => t.rows.length === 0)).toBe(true);
  });
});

describe("exportTables: determinism and purity", () => {
  it("gives the same tables for any order of the input", () => {
    const base = exportTables(fixture(), options);
    fc.assert(
      fc.property(fc.shuffledSubarray(fixture(), { minLength: 0 }).chain((subset) => fc.tuple(fc.constant(subset), fc.shuffledSubarray(subset, { minLength: subset.length, maxLength: subset.length }))), ([subset, shuffled]) => {
        expect(exportTables(shuffled, options)).toEqual(exportTables(subset, options));
      }),
      { seed: 20261028, numRuns: 100 },
    );
    expect(exportTables([...fixture()].reverse(), options)).toEqual(base);
  });

  it("does not change its input", () => {
    const input = fixture();
    const copy = JSON.stringify(input);
    exportTables(input, withIds);
    expect(JSON.stringify(input)).toBe(copy);
    const frozen = JSON.parse(copy) as StoredRecord[];
    const deep = (value: unknown): void => {
      if (typeof value === "object" && value !== null) {
        Object.freeze(value);
        Object.values(value).forEach(deep);
      }
    };
    deep(frozen);
    expect(() => exportTables(frozen, options)).not.toThrow();
  });
});

// ---------------------------------------------------------------- CSV: second road, a small RFC 4180 reader

/** Reads RFC 4180 text into rows of fields. Written apart from the writer, on purpose. */
function parseCsv(input: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  let i = 0;
  while (i < input.length) {
    const ch = input.charAt(i);
    if (quoted) {
      if (ch === '"') {
        if (input.charAt(i + 1) === '"') {
          value += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else value += ch;
      i += 1;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(value);
      value = "";
    } else if (ch === "\r" && input.charAt(i + 1) === "\n") {
      row.push(value);
      rows.push(row);
      row = [];
      value = "";
      i += 1;
    } else value += ch;
    i += 1;
  }
  if (quoted) throw new Error("unterminated quote");
  if (value !== "" || row.length > 0) {
    row.push(value);
    rows.push(row);
  }
  return rows;
}

const csvTable = (rows: readonly (readonly Cell[])[], headers: readonly string[]): ExportTable => ({
  name: "t",
  columns: headers.map((header, i) => ({ key: `c${i}`, header, unit: null })),
  rows,
});

describe("toCsv: examples by hand", () => {
  const t = csvTable([[T("Oats"), N("13.5"), null], [T('say "hi"; ok'), N("-2"), T("a\r\nb")]], ["name", "value", "note"]);

  it("Italian Excel: semicolon and decimal comma, quotes and line breaks inside a field", () => {
    expect(toCsv(t, SEMI)).toBe('name;value;note\r\nOats;13,5;\r\n"say ""hi""; ok";-2;"a\r\nb"\r\n');
  });

  it("comma and decimal point: a comma in text is quoted, the number is untouched", () => {
    expect(toCsv(csvTable([[T("a,b"), N("1.5")]], ["x", "y"]), COMMA)).toBe("x,y\r\n\"a,b\",1.5\r\n");
  });

  it("with the decimal comma and the comma delimiter the number is quoted, so it stays one field", () => {
    const csv = toCsv(csvTable([[N("1.5"), N("2")]], ["x", "y"]), { delimiter: ",", decimal: "," });
    expect(csv).toBe('x,y\r\n"1,5",2\r\n');
    expect(parseCsv(csv, ",")[1]).toEqual(["1,5", "2"]);
  });

  it("the byte order mark is optional", () => {
    expect(toCsv(t, SEMI).startsWith("﻿")).toBe(false);
    expect(toCsv(t, { ...SEMI, bom: true }).startsWith("﻿name;")).toBe(true);
  });

  it("an empty table is the header only", () => {
    expect(toCsv(csvTable([], ["a", "b"]), COMMA)).toBe("a,b\r\n");
  });

  it("a one-column table writes an empty cell as \"\" so it is not a blank line", () => {
    const csv = toCsv(csvTable([[null], [T("x")]], ["h"]), COMMA);
    expect(csv).toBe('h\r\n""\r\nx\r\n');
    expect(parseCsv(csv, ",")).toEqual([["h"], [""], ["x"]]);
  });

  it("a real export is readable back with the right number of rows and columns", () => {
    for (const t2 of exportTables(fixture(), options).tables) {
      for (const csvOptions of [SEMI, COMMA]) {
        const rows = parseCsv(toCsv(t2, csvOptions), csvOptions.delimiter);
        expect(rows, t2.name).toHaveLength(t2.rows.length + 1);
        for (const row of rows) expect(row, t2.name).toHaveLength(t2.columns.length);
      }
    }
  });
});

describe("toCsv: formula injection", () => {
  const one = (cell: Cell): string => {
    const rows = parseCsv(toCsv(csvTable([[cell]], ["h"]), COMMA), ",");
    return (rows[1] as string[])[0] as string;
  };

  it("a text cell that starts with = + - @ tab or CR is prefixed with an apostrophe", () => {
    for (const hostile of ["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx", "=HYPERLINK(\"http://x\")", "-5", "--"]) {
      expect(one(T(hostile)), JSON.stringify(hostile)).toBe(`'${hostile}`);
    }
  });

  it("other text, even with those characters inside, is not touched", () => {
    for (const fine of ["a=1", "x-y", "2026-10-01", "mail@x", " =1", "'=1", "", "é"]) expect(one(T(fine)), JSON.stringify(fine)).toBe(fine);
  });

  it("a real negative number is a number: no prefix, with either decimal separator", () => {
    expect(one(N("-12.5"))).toBe("-12.5");
    expect(parseCsv(toCsv(csvTable([[N("-12.5")]], ["h"]), { delimiter: ";", decimal: "," }), ";")[1]).toEqual(["-12,5"]);
    expect(one(N("-0.001"))).toBe("-0.001");
  });

  it("a number cell that is not a canonical number is not trusted: it is text", () => {
    for (const fake of ["=1+1", "-1+1", "1e5", "+3", "1,5", "", "-", "1.", ".5"]) expect(one(N(fake)), JSON.stringify(fake)).toBe(FORMULA_OR_SAME(fake));
  });

  it("headers are protected too", () => {
    expect(parseCsv(toCsv(csvTable([], ["=cmd", "-x"]), COMMA), ",")[0]).toEqual(["'=cmd", "'-x"]);
  });

  it("an exported user text that is hostile leaves the export prefixed", () => {
    const evil = exportTables([live("foods", 1, { id: FOOD_A, name: "=1+1", brand: "@x", basis: "g", per100: per100(1, 1), source: "user" })], options);
    const rows = parseCsv(toCsv(table(evil, "foods"), COMMA), ",");
    expect(rows[1]?.slice(0, 2)).toEqual(["'=1+1", "'@x"]);
  });
});

/** What a text cell with this content must look like in the file. */
function FORMULA_OR_SAME(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

describe("toCsv: any hostile text stays in its cell (property)", () => {
  const nasty = fc.stringMatching(/^[a-z0-9 "',;=+\-@\t\r\né中]{0,12}$/);
  const cellArb: fc.Arbitrary<Cell> = fc.oneof(
    fc.constant(null),
    nasty.map((v) => T(v)),
    fc.tuple(fc.boolean(), fc.nat(1e9), fc.option(fc.nat(999999), { nil: undefined })).map(([neg, whole, frac]) => N(`${neg ? "-" : ""}${whole}${frac === undefined ? "" : `.${frac}`}`)),
  );

  it("rows and columns are counted exactly and every cell reads back as expected", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 5 }).chain((cols) => fc.tuple(fc.constant(cols), fc.array(fc.array(cellArb, { minLength: cols, maxLength: cols }), { maxLength: 6 }), fc.array(nasty, { minLength: cols, maxLength: cols }))),
        fc.constantFrom(COMMA, SEMI, { delimiter: ",", decimal: "," } as CsvOptions, { delimiter: ";", decimal: "." } as CsvOptions),
        ([cols, rows, headers], csvOptions) => {
          const parsed = parseCsv(toCsv(csvTable(rows, headers), csvOptions), csvOptions.delimiter);
          expect(parsed).toHaveLength(rows.length + 1);
          const expected = (cell: Cell): string => {
            if (cell === null) return "";
            if (cell.kind === "number") return csvOptions.decimal === "." ? cell.value : cell.value.replace(".", ",");
            return FORMULA_OR_SAME(cell.value);
          };
          expect(parsed[0]).toEqual(headers.map((h) => FORMULA_OR_SAME(h)));
          rows.forEach((row, r) => {
            expect(parsed[r + 1], `row ${r}`).toHaveLength(cols);
            expect(parsed[r + 1]).toEqual(row.map(expected));
          });
        },
      ),
      { seed: 20261028, numRuns: 500 },
    );
  });

  it("no text field of the file can start a formula, unless it is a number", () => {
    fc.assert(
      fc.property(fc.array(fc.array(cellArb, { minLength: 3, maxLength: 3 }), { maxLength: 5 }), (rows) => {
        const parsed = parseCsv(toCsv(csvTable(rows, ["a", "b", "c"]), COMMA), ",");
        parsed.slice(1).forEach((row, r) =>
          row.forEach((value, c) => {
            const source = rows[r]?.[c];
            if (source?.kind === "number" || value === "") return;
            expect(/^[=+\-@\t\r]/.test(value), JSON.stringify(value)).toBe(false);
          }),
        );
      }),
      { seed: 20261028, numRuns: 300 },
    );
  });
});

describe("exportTables: sessions shared with intervals.icu", () => {
  it("says which values the person changed, what intervals.icu had, and whether the session is still there", () => {
    const base = { source: "intervals", sport: "running", day: "2026-10-01", durationSeconds: 1800, externalId: "i1" };
    const rows = [
      live("activities", 90, { id: uuid(90), ...base, name: "Mine", distanceMeters: 10000, edits: { distanceMeters: { imported: 10200 }, name: { imported: null } } }),
      live("activities", 91, { id: uuid(91), ...base, source: "manual", gone: true }),
    ];
    const table = exportTables(rows, options).tables.find((t) => t.name === "activities");
    const cell = (row: number, key: string): unknown => {
      const at = table?.columns.findIndex((c) => c.key === key) ?? -1;
      return table?.rows[row]?.[at];
    };
    expect([cell(0, "name"), cell(0, "importedValues"), cell(0, "onIntervals")]).toEqual([{ kind: "text", value: "Mine" }, { kind: "text", value: "name=(none); distanceMeters=10200" }, { kind: "text", value: "true" }]);
    expect([cell(1, "importedValues"), cell(1, "onIntervals")]).toEqual([null, { kind: "text", value: "false" }]);
  });
});
