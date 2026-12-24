/**
 * R12 — one-way, repeatable importer from the old Engine (ADR 0005).
 *
 * WHAT IT READS (format recovered from `iantomasi-nicola/engine`, `source/engine.html`, read only):
 * the backup file `engine-backup-YYYY-MM-DD.json` written by `backupData()`
 *   `{ app: "Engine" (older: "Fuel"), version: 1..3 (BK_VERSION), exported: ISO time,
 *      settings, foods, recipes, days, logm, train, body, shop, photos? }`;
 * the same object without the envelope (the device copy `localStorage["fuelplanner.v1"]`); or the rows of
 * the old Supabase table `engine_docs(path, data)` (`settings|shop|body|train`, `lib/<kind>/<id>`).
 *  - `foods[id]`: `{ id, name, brand, barcode, unit: "g"|"ml", per: { kcal, p, c, f, fib, sug, sat, salt, …micros },
 *    servings: [{ l, g }], pack (g|ml), countable, source: custom|off|label|ocr|ai|builtin|builtin-edit, est, hidden, cat, role, meals, fav, noPlan }`.
 *    `null`/missing optional nutrients are unknown (F-09). `hidden` marks the bin (still used by old plans).
 *  - `recipes[id]`: `{ id, name, servings, ingredients: [{ food, g }], note, time, hidden, meals, fav, source }`.
 *  - `days[YYYY-MM-DD]`: `{ date, meals: { <mealId>: [item] }, lock: { <mealId>: true }, adj, override, training }`,
 *    item `{ id, kind: food|recipe|quick, ref, qty (g|ml for a food, portions for a recipe), eaten, snap, took, m (quick) }`.
 *  - `logm[YYYY-MM].days[YYYY-MM-DD]`: `{ weight, weightSrc: man|icu, estW, bf, bfSrc, bfIcu, planned: [session], plannedDel,
 *    workouts, wsess, sleep, rhr, hrv, steps, water, caff, supp, jr, nap(s) … }`, session `{ ext: "icu-<id>", sport, note, min, km, script, dirty, pushNew }`.
 *  - `body`: `{ w: { day: kg }, m: { day: measurements }, photos: [...] }`; `train`: `{ goals: [{ id, kind, target, startVal, start, due, doneOn, km, ex, name }], tests, pbs, … }`;
 *    `shop`: `{ pantry: { foodId: { g, exp, pw, pk, u } }, buys, prices, extras, checked, receipts, rcMap, … }`.
 *
 * WHAT IT DOES: `planLegacyImport` is pure and writes nothing. Every legacy row ends in exactly one place:
 * a Sinew record (made by the domain factory, written by the bridge `*ToData`, read back by `*FromData`),
 * the quarantine (with its original payload and a one-line reason), the discarded list (removed by the user's
 * decision G3: energy battery and naps, sleep estimate, receipt reader, push-up counter) or the skipped list
 * (bin entries nothing uses, interface state, rest-day markers). Ids are UUID v5 of the legacy path, so the same
 * file always gives the same records. `applyLegacyImport` (legacy-apply.ts) writes the plan through `putRecord`.
 */
import { dayTotals, isIsoDate, type Food, type FoodSource, type IsoDate, type PlanItem, type Recipe, type Result, ok } from "@sinew/domain";
import { foodFromData, planItemFromData, recipeFromData } from "./domain-records";
import type { LegacyPhotoSource } from "./legacy-photos";
import { importBody, LEGACY_MEASURE_SITES } from "./legacy-body";
import { LEGACY_PROFILE_DATA_FIELDS, legacyProfileShown } from "./legacy-profile";
import { legacyWellnessCount, legacyWellnessValues } from "./legacy-wellness";
import type { LegacySettingsOffer } from "./legacy-settings";
import { importNutrition } from "./legacy-nutrition";
import {
  LEGACY_TARGET_COLLECTIONS,
  LegacyPlanBuilder,
  type LegacyNote,
  type LegacyQuarantined,
  type LegacyRecord,
  type LegacyTargetCollection,
  type LegacyUnmappedField,
  type LegacyWarning,
} from "./legacy-plan";
import { RESULT_LISTS } from "./legacy-train";
import { dayOf, entriesOf, field, isObj, listOf, numberOf, readLegacyState, sub, type LegacyFileError, type LegacyState } from "./legacy-read";
import { pathKey } from "./legacy-ids";

export interface LegacyImportOptions {
  /** Day of the opening stock; by default the export day of the file. */
  readonly stockDay?: IsoDate;
  /** A logged weight without origin: `quarantine` (default) or taken as typed by hand. */
  readonly unknownWeightSource?: "quarantine" | "manual";
  /** Sinew source for foods marked `builtin`; without it they are quarantined. */
  readonly builtinFoodSource?: FoodSource;
  /** Extra legacy-shaped foods (`{ id: food }`), used only when an imported row refers to them. */
  readonly referenceFoods?: unknown;
  /** The daily target taken from the old settings: `week`, `type:<id>` (see `plan.settings.candidates`), or `none`. Absent: not imported. */
  readonly targets?: string;
  /** Percent above Engine's point value that becomes the maximum of the chosen target; default 5 (decision SNW-946 (a)), 0 = the point value. */
  readonly targetTolerancePercent?: number;
}

/** One comparison between the old data and what the plan creates. `matches` is false when something is not accounted for. */
export interface LegacyParityCheck {
  readonly name: string;
  readonly legacy: number;
  readonly imported: number;
  readonly matches: boolean;
  readonly note: string;
}

/** A day of the meal plan whose energy differs between the old reading and the imported records. */
export interface LegacyDayParity {
  readonly day: IsoDate;
  readonly legacyKcal: number;
  readonly importedKcal: number;
  /** Quarantine entries of that day's meals (items, eaten recipe snapshots): they explain the difference. */
  readonly quarantinedEntries: number;
}

export interface LegacyImportPlan {
  readonly source: { readonly app: string | null; readonly version: number | null; readonly exported: string | null };
  readonly records: readonly LegacyRecord[];
  /** Progress photos found in the file, to be made into thumbnails by the app (the planner does not decode images). */
  readonly photos: readonly LegacyPhotoSource[];
  readonly quarantine: readonly LegacyQuarantined[];
  readonly discarded: readonly LegacyNote[];
  readonly skipped: readonly LegacyNote[];
  readonly warnings: readonly LegacyWarning[];
  readonly unmapped: readonly LegacyUnmappedField[];
  readonly counts: Readonly<Record<LegacyTargetCollection, number>>;
  readonly parity: readonly LegacyParityCheck[];
  readonly dayParity: readonly LegacyDayParity[];
  /** The daily targets the settings offer and the one taken into the plan. */
  readonly settings: LegacySettingsOffer;
}

export type { LegacyFileError } from "./legacy-read";
import { withoutSecretValues } from "./secret-names";

/** The plan of an import. Pure: same input and options, same plan, and nothing is written. */
export function planLegacyImport(rawBackup: unknown, options: LegacyImportOptions = {}): Result<LegacyImportPlan, LegacyFileError> {
  const state = readLegacyState(rawBackup);
  if (!state.ok) return state;
  const s = state.value;
  const part = (name: Parameters<typeof s.parts.get>[0]): unknown => s.parts.get(name);
  const b = new LegacyPlanBuilder();
  const exportedDay = s.exported === null ? null : s.exported.slice(0, 10);
  const stockDay = options.stockDay ?? (exportedDay !== null && isIsoDate(exportedDay) ? exportedDay : null);

  importNutrition(
    b,
    { foods: part("foods"), recipes: part("recipes"), days: part("days"), shop: part("shop"), referenceFoods: options.referenceFoods },
    { stockDay, ...(options.builtinFoodSource === undefined ? {} : { builtinFoodSource: options.builtinFoodSource }) },
  );
  const settings = importBody(
    b,
    { body: part("body"), logm: part("logm"), train: part("train"), settings: part("settings"), shop: part("shop"), photos: part("photos") },
    { unknownWeightSource: options.unknownWeightSource ?? "quarantine", ...(options.targets === undefined ? {} : { targets: options.targets }), ...(options.targetTolerancePercent === undefined ? {} : { targetTolerancePercent: options.targetTolerancePercent }) },
  );
  for (const [key, value] of s.unknown) b.quarantined(pathKey(key, 80), "a part this importer does not know", withoutSecretValues(value));

  const records = [...b.records].sort((x, y) => (x.collection === y.collection ? (x.id < y.id ? -1 : 1) : x.collection < y.collection ? -1 : 1));
  const counts = Object.fromEntries(LEGACY_TARGET_COLLECTIONS.map((c) => [c, b.count(c)])) as Record<LegacyTargetCollection, number>;
  const { parity, dayParity } = compareParity(s, b, options.referenceFoods);
  return ok({
    source: { app: s.app, version: s.version, exported: s.exported },
    records,
    photos: b.photos,
    quarantine: b.quarantine,
    discarded: b.discarded,
    skipped: b.skipped,
    warnings: b.warnings,
    unmapped: b.unmappedList(),
    counts,
    parity,
    dayParity,
    settings,
  });
}

// ---------------------------------------------------------------- parity: the old numbers read the old way, against the new records

const round = (n: number): number => Math.round(n * 100) / 100;

function check(name: string, legacy: number, imported: number, otherwise: string): LegacyParityCheck {
  const matches = Math.abs(legacy - imported) < 0.005;
  return { name, legacy: round(legacy), imported: round(imported), matches, note: matches ? "" : otherwise };
}

function compareParity(s: LegacyState, b: LegacyPlanBuilder, referenceFoods: unknown): { parity: LegacyParityCheck[]; dayParity: LegacyDayParity[] } {
  const quarantined = new Set(b.quarantine.map((q) => q.path));
  const imported = (collection: LegacyTargetCollection): readonly LegacyRecord[] => b.records.filter((r) => r.collection === collection);
  const parity: LegacyParityCheck[] = [];

  // Foods and recipes: every visible one is a record or is in quarantine.
  for (const [partName, collection] of [["foods", "foods"], ["recipes", "recipes"]] as const) {
    const visible = entriesOf(s.parts.get(partName)).filter(([, v]) => !(isObj(v) && field(v, "hidden") === true)).map(([k]) => `${partName}/${pathKey(k, 80)}`);
    const made = new Set(imported(collection).map((r) => r.legacyPath));
    const accounted = visible.filter((p) => made.has(p) || quarantined.has(p)).length;
    parity.push(check(`${partName}: visible in the old Engine = imported + quarantined`, visible.length, accounted, "some rows are neither imported nor in quarantine"));
    parity.push(check(`${partName}: visible in the old Engine = imported`, visible.length, visible.filter((p) => made.has(p)).length, "the difference is in the quarantine"));
  }

  // Meal plan items and eaten ones.
  let items = 0;
  let eaten = 0;
  for (const [, day] of entriesOf(s.parts.get("days"))) {
    for (const [, list] of entriesOf(sub(day, "meals"))) {
      for (const item of listOf(list)) {
        items += 1;
        if (isObj(item) && field(item, "eaten") === true) eaten += 1;
      }
    }
  }
  const itemPath = /^days\/[^/]+\/[^/]+\/[^/#]+$/;
  const quarantinedItems = b.quarantine.filter((q) => itemPath.test(q.path)).length;
  // A day (or a meal) quarantined whole holds its items: they are accounted for by that entry.
  const wholeDays = new Set(b.quarantine.filter((q) => /^days\/[^/]+$/.test(q.path)).map((q) => q.path));
  let itemsInWholeDays = 0;
  for (const [date, day] of entriesOf(s.parts.get("days"))) {
    if (!wholeDays.has(`days/${pathKey(date, 40)}`)) continue;
    for (const [, list] of entriesOf(sub(day, "meals"))) itemsInWholeDays += listOf(list).length;
  }
  parity.push(check("plan: old items = plan items + quarantined items", items, imported("plan_items").length + quarantinedItems + itemsInWholeDays, "some items are in a quarantined day or meal"));
  parity.push(check("plan: eaten items = meal log entries", eaten, imported("meal_log").length, "eaten items in quarantine (quick adds, missing foods)"));

  // Weigh-ins: the old series (`weightsSeries`: body.w, then the log without estimates) against the records.
  const series = new Map<string, number>();
  for (const [d, v] of entriesOf(sub(s.parts.get("body"), "w"))) {
    const kg = numberOf(v);
    if (dayOf(d) !== null && kg !== null && kg > 0) series.set(d, kg);
  }
  for (const [, doc] of entriesOf(s.parts.get("logm"))) {
    for (const [d, day] of entriesOf(sub(doc, "days"))) {
      const kg = isObj(day) ? numberOf(field(day, "weight")) : null;
      if (dayOf(d) !== null && isObj(day) && kg !== null && kg > 0 && field(day, "estW") !== true) series.set(d, kg);
    }
  }
  const weighIns = imported("weigh_ins").map((r) => numberOf(sub(r.data, "weightKg")) ?? 0);
  parity.push(check("weigh-ins: days with a weight", series.size, weighIns.length, "weights without a known origin are in quarantine (option unknownWeightSource)"));
  parity.push(check("weigh-ins: sum of kg", [...series.values()].reduce((a, x) => a + x, 0), weighIns.reduce((a, x) => a + x, 0), "see the count above"));

  // Body measurements: every value the old sheet would show (a site above 0 on a real day) is a record or in quarantine.
  const shown: string[] = [];
  for (const [d, row] of entriesOf(sub(s.parts.get("body"), "m"))) {
    if (dayOf(d) === null) continue;
    for (const [k, v] of entriesOf(row)) {
      const cm = numberOf(v);
      if (LEGACY_MEASURE_SITES.has(k) && cm !== null && cm > 0) shown.push(`body/m/${pathKey(d, 40)}#${pathKey(k, 40)}`);
    }
  }
  const measured = new Set(imported("body_measurements").map((r) => r.legacyPath));
  parity.push(check("measurements: shown by the old Engine = imported + quarantined", shown.length, shown.filter((p) => measured.has(p) || quarantined.has(p)).length, "some values are neither imported nor in quarantine"));
  parity.push(check("measurements: shown by the old Engine = imported", shown.length, shown.filter((p) => measured.has(p)).length, "the difference is in the quarantine"));
  const cmShown = entriesOf(sub(s.parts.get("body"), "m")).reduce((a, [d, row]) => a + (dayOf(d) === null ? 0 : entriesOf(row).reduce((x, [k, v]) => x + (LEGACY_MEASURE_SITES.has(k) ? Math.max(numberOf(v) ?? 0, 0) : 0), 0)), 0);
  parity.push(check("measurements: sum of cm", cmShown, imported("body_measurements").reduce((a, r) => a + (numberOf(sub(r.data, "valueCm")) ?? 0), 0), "see the count above"));

  // Daily readings and journal: every value the old log would show is a field of a record or in quarantine.
  let shownValues = 0;
  let waterShown = 0;
  let rhrShown = 0;
  for (const [, doc] of entriesOf(s.parts.get("logm"))) {
    for (const [d, day] of entriesOf(sub(doc, "days"))) {
      if (dayOf(d) === null || !isObj(day)) continue;
      const v = legacyWellnessValues(day);
      shownValues += legacyWellnessCount(v);
      waterShown += v.waterMl ?? 0;
      rhrShown += v.restingHeartRate ?? 0;
    }
  }
  const wellness = imported("daily_wellness");
  const fieldsImported = wellness.reduce((a, r) => a + Object.keys(r.data as Record<string, unknown>).filter((k) => k !== "id" && k !== "day").length, 0);
  const fieldsQuarantined = b.quarantine.filter((q) => /#wellness\.(rhr|hrv|sleep|water|jr\.[pmesn])$/.test(q.path)).length;
  parity.push(check("wellness: values shown by the old Engine = fields imported + quarantined", shownValues, fieldsImported + fieldsQuarantined, "some values are neither imported nor in quarantine"));
  parity.push(check("wellness: sum of water (ml)", waterShown, wellness.reduce((a, r) => a + (numberOf(sub(sub(r.data, "waterMl"), "value")) ?? 0), 0), "water in quarantine"));
  parity.push(check("wellness: sum of resting heart rate (bpm)", rhrShown, wellness.reduce((a, r) => a + (numberOf(sub(sub(r.data, "restingHeartRate"), "value")) ?? 0), 0), "resting heart rate in quarantine"));

  // Profile: every typed field of the old profile (sex, birth date, height) is a field of the profile record or in quarantine.
  const profileShown = legacyProfileShown(s.parts.get("settings"));
  const profileImported = imported("profile").reduce((a, r) => a + LEGACY_PROFILE_DATA_FIELDS.filter((k) => sub(r.data, k) !== undefined).length, 0);
  const profileQuarantined = b.quarantine.filter((q) => /^settings\/fit\/profile#(sex|dob|height)$/.test(q.path)).length;
  parity.push(check("profile: fields typed in the old Engine = imported + quarantined", profileShown, profileImported + profileQuarantined, "some profile fields are neither imported nor in quarantine"));

  // Pantry: the level in stock against the opening movements.
  const pantry = entriesOf(sub(s.parts.get("shop"), "pantry"))
    .map(([, p]) => numberOf(sub(p, "g")))
    .filter((g): g is number => g !== null && g > 0);
  const moved = imported("stock_movements").map((r) => numberOf(sub(sub(r.data, "quantity"), "amount")) ?? 0);
  parity.push(check("pantry: foods in stock = opening movements", pantry.length, moved.length, "stock of foods in quarantine"));
  parity.push(check("pantry: total amount (g + ml)", pantry.reduce((a, x) => a + x, 0), moved.reduce((a, x) => a + x, 0), "stock of foods in quarantine"));

  // Done sessions: every legacy session is an activity, in quarantine or a rest marker; the minutes are summed twice (old `min`, new seconds).
  let sessions = 0;
  let minutes = 0;
  for (const [, doc] of entriesOf(s.parts.get("logm"))) {
    for (const [, day] of entriesOf(sub(doc, "days"))) {
      for (const w of listOf(isObj(day) ? field(day, "workouts") : undefined)) {
        sessions += 1;
        const min = isObj(w) ? numberOf(field(w, "min")) : null;
        if (isObj(w) && field(w, "sport") !== "Rest" && min !== null && min > 0) minutes += min;
      }
    }
  }
  const sessionPath = /\/workouts\/[^/]+$/;
  const accountedSessions = imported("activities").length + b.quarantine.filter((q) => sessionPath.test(q.path)).length + b.skipped.filter((n) => sessionPath.test(n.path)).length;
  parity.push(check("done sessions: old sessions = activities + quarantined + rest markers", sessions, accountedSessions, "some sessions are neither imported nor in quarantine"));
  const importedMinutes = imported("activities").reduce((a, r) => a + (numberOf(sub(r.data, "durationSeconds")) ?? 0) / 60, 0);
  parity.push(check("done sessions: total minutes", minutes, importedMinutes, "sessions in quarantine (no sport, doubled intervals.icu recording)"));

  // Measured results of `train`: every row is a record, a result that was not a record when logged (skipped) or in quarantine.
  let results = 0;
  const train = s.parts.get("train");
  for (const list of RESULT_LISTS) results += listOf(sub(train, list)).length;
  const resultPath = new RegExp(`^train/(${RESULT_LISTS.join("|")})/`);
  const accountedResults = imported("personal_records").length + b.quarantine.filter((q) => resultPath.test(q.path)).length + b.skipped.filter((n) => resultPath.test(n.path)).length;
  parity.push(check("train results: old rows = records + not-a-record + quarantined", results, accountedResults, "some results are neither imported nor in quarantine"));

  const dayParity = compareDays(s, b, referenceFoods);
  const legacyKcal = dayParity.all.reduce((a, d) => a + d.legacyKcal, 0);
  const importedKcal = dayParity.all.reduce((a, d) => a + d.importedKcal, 0);
  parity.push(check("plan: energy of every planned day (kcal)", legacyKcal, importedKcal, "see the days listed in dayParity"));
  return { parity, dayParity: dayParity.all.filter((d) => Math.abs(d.legacyKcal - d.importedKcal) >= 0.5) };
}

/** Legacy kcal of a food per 100 (unknown counted as 0, as the old Engine summed energy). */
function legacyKcalPer100(food: unknown): number {
  const per = isObj(food) ? field(food, "per") : undefined;
  return isObj(per) ? numberOf(field(per, "kcal")) ?? 0 : 0;
}

/**
 * The energy of each planned day twice: once the old way (`itemMacros`: food kcal × qty / 100; recipe totals × qty / servings,
 * from the eaten snapshot when there is one; quick adds as typed), once with the domain's `dayTotals` on the imported records.
 */
function compareDays(s: LegacyState, b: LegacyPlanBuilder, referenceFoods: unknown): { all: LegacyDayParity[] } {
  const oldFoods = new Map<string, unknown>([...entriesOf(referenceFoods), ...entriesOf(s.parts.get("foods"))]);
  const oldRecipes = new Map<string, unknown>(entriesOf(s.parts.get("recipes")));
  const recipeKcal = (servings: unknown, ingredients: unknown): number | null => {
    const sv = numberOf(servings) ?? 1;
    const total = listOf(ingredients).reduce<number>((a, i) => (isObj(i) ? a + (legacyKcalPer100(oldFoods.get(String(field(i, "food")))) * (numberOf(field(i, "g")) ?? 0)) / 100 : a), 0);
    return sv > 0 ? total / sv : null;
  };
  const itemKcal = (item: unknown): number => {
    if (!isObj(item)) return 0;
    const qty = numberOf(field(item, "qty")) ?? 0;
    const kind = field(item, "kind");
    if (kind === "quick") {
      const m = field(item, "m");
      return isObj(m) ? numberOf(field(m, "kcal")) ?? 0 : 0;
    }
    if (kind === "recipe") {
      const snap = field(item, "snap");
      const r = oldRecipes.get(String(field(item, "ref")));
      const per = isObj(snap) ? recipeKcal(field(snap, "sv"), field(snap, "ing")) : isObj(r) ? recipeKcal(field(r, "servings"), field(r, "ingredients")) : null;
      return per === null ? 0 : per * qty;
    }
    return (legacyKcalPer100(oldFoods.get(String(field(item, "ref")))) * qty) / 100;
  };

  const foods = new Map<string, Food>();
  const recipes = new Map<string, Recipe>();
  const items: PlanItem[] = [];
  for (const r of b.records) {
    if (r.collection === "foods") {
      const f = foodFromData(r.data);
      if (f.ok) foods.set(f.value.id, f.value);
    } else if (r.collection === "recipes") {
      const x = recipeFromData(r.data);
      if (x.ok) recipes.set(x.value.id, x.value);
    } else if (r.collection === "plan_items") {
      const x = planItemFromData(r.data);
      if (x.ok) items.push(x.value);
    }
  }

  const all: LegacyDayParity[] = [];
  for (const [date, day] of entriesOf(s.parts.get("days"))) {
    const iso = dayOf(date);
    if (iso === null || !isObj(day)) continue;
    let legacyKcal = 0;
    for (const [, list] of entriesOf(field(day, "meals"))) for (const item of listOf(list)) legacyKcal += itemKcal(item);
    const totals = dayTotals(items, iso, foods, recipes);
    const importedKcal = totals.ok ? totals.value.nutrients.kcal.total : 0;
    const prefix = `days/${date}/`;
    all.push({ day: iso, legacyKcal: round(legacyKcal), importedKcal: round(importedKcal), quarantinedEntries: b.quarantine.filter((q) => q.path.startsWith(prefix)).length });
  }
  return { all: all.sort((x, y) => (x.day < y.day ? -1 : 1)) };
}
