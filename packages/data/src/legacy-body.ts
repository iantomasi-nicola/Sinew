import { createBodyMeasurement, createDailySteps, createGoal, createPlannedWorkout, createWeighIn, type BodySite, type GoalKind, type IsoDate, type PlannedWorkout, type WeighInSource } from "@sinew/domain";
import { canonicalJson, toJson } from "./json";
import { fingerprint, pathKey } from "./legacy-ids";
import { dayOf, entriesOf, field, isLegacyId, isObj, listOf, numberOf, sub, textOf, type Obj } from "./legacy-read";
import { importPhotos } from "./legacy-photos";
import type { LegacyPlanBuilder } from "./legacy-plan";
import { bodyMeasurementToData } from "./measure-records";
import { importDoneSessions, importResults, RESULT_LISTS } from "./legacy-train";
import { importSupplements, importSupplementTicks, type SupplementIndex } from "./legacy-supplements";
import { importSettingsRest, toleranceOf, type LegacySettingsOffer } from "./legacy-settings";
import { importProfile, LEGACY_PROFILE_FIELDS, legacyProfileOf } from "./legacy-profile";
import { dailyStepsToData } from "./activity-records";
import { importWellness, LEGACY_WELLNESS_DAY_KEYS } from "./legacy-wellness";
import { goalToData, plannedWorkoutToData, weighInToData } from "./training-records";

/**
 * Weigh-ins, the daily log, goals and the planned sessions of the old Engine, plus the parts that have
 * no Sinew collection yet (quarantined) and those the user removed from the product (discarded).
 */

export interface BodyOptions {
  /** A logged weight without `weightSrc` (older data): quarantined by default, since its origin is not known. */
  readonly unknownWeightSource: "quarantine" | "manual";
  /** The daily target chosen from the settings (`week`, `type:<id>`), or `none`/absent for no target. */
  readonly targets?: string;
  /** Percent above Engine's point value that becomes the maximum of the chosen target (default 5, see `toleranceOf`). */
  readonly targetTolerancePercent?: number;
}

/** Fields of a log day removed from the product by the user's decision (27/10, G3): energy battery and naps. */
const DISCARDED_LOG_FIELDS: ReadonlyMap<string, string> = new Map([
  ["nap", "energy battery and naps: removed by decision (G3, 27/10)"],
  ["naps", "energy battery and naps: removed by decision (G3, 27/10)"],
  ["napAt", "energy battery and naps: removed by decision (G3, 27/10)"],
]);
/** Fields of a log day read here. */
const LOG_READ = new Set(["steps", "supp", "weight", "weightSrc", "estW", "bf", "bfSrc", "planned", "workouts", "wsess", "plannedDel"]);
const PLANNED_FIELDS = new Set(["ext", "sport", "note", "name", "script", "min", "dirty", "pushNew"]);
const GOAL_FIELDS = new Set(["id", "kind", "target", "startVal", "start", "due", "doneOn"]);

/** Parts of the shop document: interface state (not data) and the receipt reader (removed by decision). */
const SHOP_UI_STATE = new Set(["checked", "range", "mode", "cFrom", "cTo", "mig", "store"]);
const SHOP_DISCARDED = new Set(["receipts", "rcMap", "rcTodo"]);

interface WeightCandidate {
  readonly path: string;
  readonly kg: number;
  readonly source: WeighInSource;
  readonly bodyFat: number | null;
  readonly payload: unknown;
}

export function importBody(
  b: LegacyPlanBuilder,
  parts: { readonly body: unknown; readonly logm: unknown; readonly train: unknown; readonly settings: unknown; readonly shop: unknown; readonly photos: unknown },
  options: BodyOptions,
): LegacySettingsOffer {
  const weights = new Map<IsoDate, WeightCandidate>();
  const fromBody = new Map<IsoDate, { path: string; kg: number; payload: unknown }>();

  // ---------------------------------------------------------------- body: weights typed at setup, measurements, photos
  if (isObj(parts.body)) {
    for (const [key, value] of entriesOf(parts.body)) {
      if (key === "w") {
        for (const [d, v] of entriesOf(value)) {
          const path = `body/w/${pathKey(d, 40)}`;
          const day = dayOf(d);
          const kg = numberOf(v);
          if (day === null || kg === null || !(kg > 0)) b.quarantined(path, day === null ? "the key is not a calendar day" : "not a weight greater than 0", v);
          else fromBody.set(day, { path, kg, payload: v });
        }
      } else if (key === "m") {
        importMeasurements(b, value);
      } else if (key === "photos") {
        continue; // read with the images, below
      } else b.quarantined(`body/${pathKey(key, 80)}`, "part of the body document this importer does not know", value);
    }
  }
  importPhotos(b, parts.photos, sub(parts.body, "photos"));

  // ---------------------------------------------------------------- the daily log
  const plannedExternal = new Set<string>();
  const supplements = importSupplements(b, parts.settings);
  for (const [month, doc] of entriesOf(parts.logm)) {
    const monthPath = `logm/${pathKey(month, 40)}`;
    if (!/^\d{4}-\d{2}$/.test(month) || !isObj(doc)) {
      b.quarantined(monthPath, "not a month of the daily log", doc);
      continue;
    }
    for (const [date, day] of entriesOf(field(doc, "days"))) {
      const path = `${monthPath}/${pathKey(date, 40)}`;
      const iso = dayOf(date);
      if (iso === null || !isObj(day) || date.slice(0, 7) !== month) {
        b.quarantined(path, "not a day of this month of the daily log", day);
        continue;
      }
      importLogDay(b, path, iso, day, weights, plannedExternal, supplements, options);
    }
  }
  for (const [day, w] of fromBody) {
    const logged = weights.get(day);
    if (logged === undefined) weights.set(day, { path: w.path, kg: w.kg, source: "manual", bodyFat: null, payload: w.payload });
    // The old Engine shows the logged weight of a day over the one in `body.w` (`weightsSeries`): the same choice here.
    else b.skip(w.path, logged.kg === w.kg ? "same weight as the daily log of that day" : `superseded by the daily log of that day (${logged.kg} kg instead of ${w.kg} kg)`);
  }
  for (const [day, w] of [...weights.entries()].sort(([a], [c]) => (a < c ? -1 : 1))) {
    const id = b.idFor("weigh_ins", `weigh_ins/${day}`);
    const made = createWeighIn({ id, day, weightKg: w.kg, source: w.source, ...(w.bodyFat === null ? {} : { bodyFatPercent: w.bodyFat }) });
    if (made.ok) b.add("weigh_ins", `weigh_ins/${day}`, weighInToData(made.value), w.payload);
    else b.quarantined(w.path, `weigh-in: ${made.error}`, w.payload);
  }

  importTrain(b, parts.train);
  const offer = importSettings(b, parts.settings, options.targets, options.targetTolerancePercent);
  importShopRest(b, parts.shop);
  return offer;
}

/**
 * The old measurement sheet: `body.m[day] = { site: cm }` with ten sites, a site left empty is simply absent
 * (the old Engine saves only values above 0). One record per site and day, id from the legacy path.
 * `logm[month].days[day]` has no measurements in the old Engine, so there is nothing to read there.
 */
export const LEGACY_MEASURE_SITES: ReadonlyMap<string, BodySite> = new Map([
  ["neck", "neck"],
  ["shoulders", "shoulders"],
  ["chest", "chest"],
  ["waist", "waist"],
  ["hips", "hips"],
  ["armR", "arm-right"],
  ["armL", "arm-left"],
  ["thighR", "thigh-right"],
  ["thighL", "thigh-left"],
  ["calf", "calf"],
]);

function importMeasurements(b: LegacyPlanBuilder, measures: unknown): void {
  for (const [date, row] of entriesOf(measures)) {
    const rowPath = `body/m/${pathKey(date, 40)}`;
    const day = dayOf(date);
    if (day === null || !isObj(row)) {
      b.quarantined(rowPath, day === null ? "the key is not a calendar day" : "not a set of measurements", row);
      continue;
    }
    for (const [key, v] of entriesOf(row)) {
      const path = `${rowPath}#${pathKey(key, 40)}`;
      const site = LEGACY_MEASURE_SITES.get(key);
      if (site === undefined) {
        b.quarantined(path, "a measurement site the old sheet did not offer", v);
        continue;
      }
      const cm = numberOf(v);
      if (v === null || v === "" || cm === 0) {
        b.skip(path, "empty value: the old Engine did not show it");
        continue;
      }
      if (cm === null) {
        b.quarantined(path, "not a number of centimetres", v);
        continue;
      }
      const made = createBodyMeasurement({ id: b.idFor("body_measurements", path), day, site, valueCm: cm });
      if (made.ok) b.add("body_measurements", path, bodyMeasurementToData(made.value), v);
      else b.quarantined(path, `body measurement: ${made.error}`, v);
    }
  }
}

function importLogDay(
  b: LegacyPlanBuilder,
  path: string,
  day: IsoDate,
  raw: Obj,
  weights: Map<IsoDate, WeightCandidate>,
  plannedExternal: Set<string>,
  supplements: SupplementIndex,
  options: BodyOptions,
): void {
  // Weight and body fat: one weigh-in a day.
  const kg = numberOf(field(raw, "weight"));
  const bf = numberOf(field(raw, "bf"));
  const weightPayload = Object.fromEntries(entriesOf(raw).filter(([k]) => ["weight", "weightSrc", "estW", "bf", "bfSrc"].includes(k)));
  if (kg !== null && kg > 0) {
    const src = field(raw, "weightSrc");
    const source: WeighInSource | null = src === "man" ? "manual" : src === "icu" ? "intervals" : src === undefined || src === null ? (options.unknownWeightSource === "manual" ? "manual" : null) : null;
    if (field(raw, "estW") === true) b.quarantined(`${path}#weight`, "estimated weight (filled in by the old Engine): Sinew keeps only readings", weightPayload);
    else if (source === null) b.quarantined(`${path}#weight`, `weight without a known origin (weightSrc ${JSON.stringify(src ?? null)})`, weightPayload);
    else {
      if (src === undefined || src === null) b.warn(`${path}#weight`, "weight without weightSrc: taken as typed by hand (option unknownWeightSource)");
      const bodyFat = bf !== null && bf > 0 ? bf : null;
      weights.set(day, { path: `${path}#weight`, kg, source, bodyFat, payload: weightPayload });
    }
  } else if (bf !== null && bf > 0) b.quarantined(`${path}#weight`, "body fat without a weight that day: a Sinew weigh-in needs the weight", weightPayload);

  // Resting heart rate, HRV, measured sleep, water and the journal: one daily_wellness record.
  importWellness(b, path, day, raw);
  importSteps(b, `${path}#steps`, day, field(raw, "steps"));

  // Planned sessions.
  const keys = new Map<string, number>();
  listOf(field(raw, "planned")).forEach((w, index) => {
    const own = isObj(w) ? [field(w, "ext"), field(w, "id"), field(w, "wid")].find((v): v is string => typeof v === "string" && v.trim() !== "") : undefined;
    // Without an id the content names it, as the old Engine's `ensureKeys` did: the same session gets the same id every time.
    const base = own ?? fingerprint(canonicalJson(toJson(w))).slice(5, 21);
    const n = (keys.get(base) ?? 0) + 1;
    keys.set(base, n);
    importPlanned(b, pathKey(`${path}/planned/${n === 1 ? base : `${base}~${n}`}`, 300), day, w, index, plannedExternal);
  });
  listOf(field(raw, "plannedDel")).forEach((x, i) => b.quarantined(`${path}/plannedDel/${i}`, "a deletion still to be sent to intervals.icu: Sinew does not send it", x));
  importDoneSessions(b, path, day, raw);
  importSupplementTicks(b, path, day, raw, supplements);

  // Everything else of the day: discarded by decision, or kept in quarantine as one entry.
  const rest: (readonly [string, unknown])[] = [];
  for (const [k, v] of entriesOf(raw)) {
    if (LOG_READ.has(k) || LEGACY_WELLNESS_DAY_KEYS.has(k)) continue;
    const decision = DISCARDED_LOG_FIELDS.get(k);
    if (decision !== undefined) b.discard(`${path}.${k}`, decision);
    else rest.push([k, v]);
  }
  if (rest.length > 0) b.quarantined(`${path}#log`, `daily log without a Sinew collection yet: ${rest.map(([k]) => k).join(", ")}`, Object.fromEntries(rest));
}

/**
 * The day's steps: a whole count above 0 becomes a `daily_steps` record typed by the person (`source: "user"`: the old log does not say
 * where the count came from, so it is never mixed with an intervals.icu total of the same day). 0 is «not recorded» (null is not 0);
 * anything else waits in quarantine with its payload.
 */
function importSteps(b: LegacyPlanBuilder, path: string, day: IsoDate, value: unknown): void {
  if (value === undefined || value === null) return;
  const steps = numberOf(value);
  if (steps === 0) return b.discard(path, "0 steps is «not recorded» in Sinew (a watch left at home): nothing to import");
  const made = steps === null ? null : createDailySteps({ id: b.idFor("daily_steps", path), day, steps, source: "user" });
  if (made === null || !made.ok) return b.quarantined(path, `steps: ${String(value).slice(0, 20)} is not a whole count between 1 and 200000`, value);
  b.add("daily_steps", path, dailyStepsToData(made.value), value);
}

function importPlanned(b: LegacyPlanBuilder, path: string, day: IsoDate, w: unknown, index: number, externals: Set<string>): void {
  if (!isObj(w)) {
    b.quarantined(path, `planned.${index}: not an object`, w);
    return;
  }
  b.unmappedFields("logm.planned", w, PLANNED_FIELDS);
  const sport = textOf(field(w, "sport"))?.trim() ?? "";
  if (sport === "Rest") {
    b.skip(path, "rest day marker, not a session");
    return;
  }
  const title = [field(w, "note"), field(w, "name"), sport].map((v) => (typeof v === "string" ? v.trim() : "")).find((v) => v !== "") ?? "";
  const minutes = numberOf(field(w, "min"));
  const ext = textOf(field(w, "ext")) ?? "";
  const fromIntervals = ext.startsWith("icu-") && ext.length > 4;
  const externalId = fromIntervals ? ext.slice(4) : undefined;
  if (externalId !== undefined && externals.has(externalId)) {
    b.quarantined(path, `the same intervals.icu event (${externalId.slice(0, 40)}) is planned twice`, w);
    return;
  }
  const sync: PlannedWorkout["sync"] = fromIntervals ? (field(w, "dirty") === true ? "needs-send" : "in-sync") : field(w, "pushNew") === true ? "needs-send" : "local-only";
  const made = createPlannedWorkout({
    id: b.idFor("planned_workouts", path),
    day,
    title,
    sport,
    script: textOf(field(w, "script")) ?? "",
    ...(minutes !== null && minutes > 0 ? { durationSeconds: Math.round(minutes * 60) } : {}),
    source: fromIntervals ? "intervals" : "local",
    ...(externalId === undefined ? {} : { externalId }),
    sync,
  });
  if (!made.ok) {
    b.quarantined(path, `planned workout: ${made.error}`, w);
    return;
  }
  if (b.add("planned_workouts", path, plannedWorkoutToData(made.value), w) && externalId !== undefined) externals.add(externalId);
}

/** Old goal kinds that fit a Sinew goal: the body ones. The others name an exercise or a distance, which a Sinew goal cannot hold. */
const GOAL_KINDS: ReadonlyMap<string, { kind: GoalKind; unit: string }> = new Map([
  ["weight", { kind: "weight", unit: "kg" }],
  ["bf", { kind: "body-fat", unit: "%" }],
]);

function importGoal(b: LegacyPlanBuilder, path: string, g: unknown): void {
  if (!isObj(g)) {
    b.quarantined(path, "not an object", g);
    return;
  }
  b.unmappedFields("train.goals", g, GOAL_FIELDS);
  const kind = field(g, "kind");
  const mapped = typeof kind === "string" ? GOAL_KINDS.get(kind) : undefined;
  if (mapped === undefined) {
    const why =
      kind === "run"
        ? "running goal: its start is a VDOT, which needs a race-prediction formula that Sinew no longer has"
        : `goal kind "${String(kind).slice(0, 20)}": a Sinew goal has no exercise, distance or name field yet`;
    b.quarantined(path, why, g);
    return;
  }
  const target = numberOf(field(g, "target"));
  const start = numberOf(field(g, "startVal"));
  const startDay = dayOf(field(g, "start"));
  if (target === null || start === null || startDay === null) {
    b.quarantined(path, target === null ? "no target" : start === null ? "no start value (the old Engine had no data when it was set)" : "no start day", g);
    return;
  }
  const deadline = dayOf(field(g, "due"));
  const achievedOn = dayOf(field(g, "doneOn"));
  const made = createGoal({
    id: b.idFor("goals", path),
    kind: mapped.kind,
    direction: start > target ? "decrease" : "increase",
    target,
    unit: mapped.unit,
    startValue: start,
    startDay,
    ...(deadline === null ? {} : { deadline }),
    ...(achievedOn === null ? {} : { achievedOn }),
  });
  if (made.ok) b.add("goals", path, goalToData(made.value), g);
  else b.quarantined(path, `goal: ${made.error}`, g);
}

/** What the report says of an old race row: not imported, and why. */
export const RACE_NOT_IMPORTED = "not imported (race module removed)";

function importTrain(b: LegacyPlanBuilder, train: unknown): void {
  importResults(b, train);
  for (const [key, value] of entriesOf(train)) {
    if ((RESULT_LISTS as readonly string[]).includes(key) && Array.isArray(value)) continue; // read by importResults: records, skipped or quarantined one by one
    const path = `train/${pathKey(key, 80)}`;
    if (key === "goals") {
      const taken = new Set<string>();
      listOf(value).forEach((g, i) => {
        const own = isObj(g) && isLegacyId(field(g, "id")) ? (field(g, "id") as string) : `#${i}`;
        const id = taken.has(own) ? `${own}~${i}` : own;
        taken.add(id);
        importGoal(b, `${path}/${id}`, g);
      });
    } else if (key === "races") {
      // The race module was removed (user, 24/12/2026): the old rows are not mapped, and the report says so one by one. They stay in the original file.
      listOf(value).forEach((_, i) => b.skip(`${path}/${i}`, RACE_NOT_IMPORTED));
    } else if (Array.isArray(value)) value.forEach((x, i) => b.quarantined(`${path}/${i}`, `training data (${key}): no Sinew collection yet`, x));
    else b.quarantined(path, `training data (${key}): no Sinew collection yet`, value);
  }
}

/** Removes the device secrets from a settings copy (they never enter a payload) and says whether any was there. */
function withoutSecrets(settings: Obj): { readonly clean: Record<string, unknown>; readonly hadKeys: boolean } {
  const clean: Record<string, unknown> = Object.fromEntries(entriesOf(settings));
  let hadKeys = false;
  if ("mapKey" in clean) {
    hadKeys = true;
    delete clean["mapKey"];
  }
  const intervals = field(settings, "intervals");
  if (isObj(intervals) && "key" in intervals) {
    hadKeys = true;
    clean["intervals"] = Object.fromEntries(entriesOf(intervals).filter(([k]) => k !== "key"));
  }
  const ai = field(settings, "ai");
  if (isObj(ai)) {
    const services = listOf(field(ai, "services")).map((s) => {
      if (!isObj(s)) return s;
      if ("key" in s) hadKeys = true;
      return Object.fromEntries(entriesOf(s).filter(([k]) => k !== "key" && k !== "check"));
    });
    if ("key" in ai) hadKeys = true;
    clean["ai"] = { ...Object.fromEntries(entriesOf(ai).filter(([k]) => k !== "key" && k !== "hidden" && k !== "services")), services };
  }
  return { clean, hadKeys };
}

function importSettings(b: LegacyPlanBuilder, settings: unknown, targets: string | undefined, tolerance: number | undefined): LegacySettingsOffer {
  const none: LegacySettingsOffer = { candidates: [], chosen: null, smart: false, tolerancePercent: toleranceOf(tolerance) };
  if (settings === undefined || settings === null) return none;
  if (!isObj(settings)) {
    b.quarantined("settings", "not an object", settings);
    return none;
  }
  const { clean, hadKeys } = withoutSecrets(settings);
  delete clean["supps"];
  if (hadKeys) b.warn("settings", "the file holds API keys: they are not imported nor kept in the quarantine (bringing them to the device is SNW-242)");
  if ("sleep" in clean) {
    b.discard("settings.sleep", "sleep estimate: removed by decision (G3, 27/10)");
    delete clean["sleep"];
  }
  const feat = field(settings, "feat");
  if (isObj(feat) && "battery" in feat) {
    b.discard("settings.feat.battery", "energy battery: removed by decision (G3, 27/10)");
    clean["feat"] = Object.fromEntries(entriesOf(feat).filter(([k]) => k !== "battery"));
  }
  const player = field(settings, "player");
  if (isObj(player) && "pushCount" in player) {
    b.discard("settings.player.pushCount", "push-up counter: removed by decision (G3, 27/10)");
    clean["player"] = Object.fromEntries(entriesOf(player).filter(([k]) => k !== "pushCount"));
  }
  importProfile(b, settings);
  const profile = legacyProfileOf(settings);
  const fit = field(settings, "fit");
  if (profile !== undefined && isObj(fit)) {
    // Sex, birth date and height are read into the Sinew profile (or skipped/quarantined there): not here twice.
    const rest = Object.fromEntries(entriesOf(profile).filter(([k]) => !(LEGACY_PROFILE_FIELDS as readonly string[]).includes(k)));
    clean["fit"] = { ...Object.fromEntries(entriesOf(fit)), profile: rest };
  }
  return importSettingsRest(b, clean, settings, targets, tolerance);
}

function importShopRest(b: LegacyPlanBuilder, shop: unknown): void {
  if (shop === undefined || shop === null) return;
  if (!isObj(shop)) {
    b.quarantined("shop", "not an object", shop);
    return;
  }
  for (const [key, value] of entriesOf(shop)) {
    const path = `shop/${pathKey(key, 80)}`;
    if (key === "pantry") continue;
    if (SHOP_DISCARDED.has(key)) b.discard(path, "receipt from a photo: removed by decision (G3, 27/10)");
    else if (SHOP_UI_STATE.has(key)) b.skip(path, "state of the old shopping screen, not data");
    else if (key === "buys") listOf(value).forEach((x, i) => b.quarantined(`${path}/${i}`, "a past purchase: spending history comes with V1.1 (L215)", x));
    else if (key === "prices" || key === "extras") continue; // read with the foods and the pantry (importPrices, importExtras)
    else b.quarantined(path, `shopping data (${key}): no Sinew collection yet`, value);
  }
}
