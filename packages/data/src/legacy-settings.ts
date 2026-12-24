import type { Json } from "./json";
import type { LegacyPlanBuilder } from "./legacy-plan";
import { entriesOf, field, isLegacyId, isObj, listOf, numberOf, sub, textOf, type Obj } from "./legacy-read";
import { NUTRITION_TARGET_LIMIT, NUTRITION_TARGETS_ID, nutritionTargetsToData, type NutritionLimits } from "./nutrition-targets-records";
import { withoutSecretValues } from "./secret-names";

/**
 * The settings of the old Engine that Sinew can keep: the daily nutrition targets.
 *
 * WHAT THE OLD ENGINE DID (read from `source/engine.html`, `computeTargets`/`targetsBase`, read only): a day has a TYPE
 * (rest, strength, endurance, hybrid, or one the person made) with grams of protein, carbs and fat; a weekly SCHEDULE
 * gives each weekday a type and an intensity level; a level except on rest days moves the day's energy by a percentage
 * (`pct`), split between carbs and fat by `carbShare`; the kcal of a day is 4p + 4c + 9f of the unrounded values.
 * With `fit.targetMode === "smart"` the targets were computed day by day from the energy model and the table below was
 * not what the person saw.
 *
 * WHAT SINEW HAS: ONE record of limits (`nutrition_targets`, kcal and the three macros, each with an optional min and
 * max). So a table of days cannot be copied: the person CHOOSES, in the preview, which number becomes the target, among
 * the week's average and the base of each day type. Nothing is chosen for them: without a choice nothing is imported.
 * Engine had a point target, not a range, so the chosen value is written as the MINIMUM (unchanged) with a MAXIMUM of
 * value + tolerance (decision of the user, SNW-946 (a)): by default +5 % on kcal and on every macro that has a limit, declared
 * in the preview and editable there (0 = the point value, min = max). The kcal source is «declared» (the person typed the
 * macros in Engine; the kcal was derived from them).
 *
 * Everything else of the settings stays in the quarantine in labelled groups, each with its reason (nothing is lost).
 */

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
/** The schedule the old Engine used for a weekday missing from the file (`defaultSettings().schedule`). */
const DEFAULT_SCHEDULE: Readonly<Record<(typeof WEEKDAYS)[number], { t: string; i: number }>> = {
  mon: { t: "strength", i: 1 },
  tue: { t: "endurance", i: 1 },
  wed: { t: "rest", i: 1 },
  thu: { t: "strength", i: 2 },
  fri: { t: "hybrid", i: 1 },
  sat: { t: "endurance", i: 2 },
  sun: { t: "rest", i: 1 },
};
const DEFAULT_CARB_SHARE = 80;

/** The tolerance above Engine's point value that becomes the maximum of each limit (percent). The user's decision (SNW-946 (a)). */
export const DEFAULT_TARGET_TOLERANCE_PERCENT = 5;
/** The largest tolerance the preview offers: more than that is a different target, not a tolerance. */
export const MAX_TARGET_TOLERANCE_PERCENT = 25;

/** A tolerance from outside: the default when absent or not a finite number, otherwise clamped to 0..MAX. */
export function toleranceOf(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_TARGET_TOLERANCE_PERCENT;
  return clamp(value, 0, MAX_TARGET_TOLERANCE_PERCENT);
}

export interface LegacyTargetCandidate {
  /** `week` or `type:<id of the day type>`. */
  readonly id: string;
  readonly kind: "week" | "type";
  /** The name the person gave the day type (empty for the week). */
  readonly name: string;
  readonly kcal: number;
  readonly protein: number;
  readonly carbs: number;
  readonly fat: number;
}

export interface LegacySettingsOffer {
  readonly candidates: readonly LegacyTargetCandidate[];
  /** The candidate id taken into the plan, or `null` when none was chosen (or it was not among the candidates). */
  readonly chosen: string | null;
  /** The file says the targets were computed day by day (`targetMode: "smart"`): no fixed table to offer. */
  readonly smart: boolean;
  /** The tolerance (percent above Engine's value) used for the maximum of the chosen target. */
  readonly tolerancePercent: number;
}

interface DayType {
  readonly id: string;
  readonly name: string;
  readonly p: number;
  readonly c: number;
  readonly f: number;
}
interface Macros {
  readonly p: number;
  readonly c: number;
  readonly f: number;
  readonly kcal: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const roundMacros = (m: Macros): Macros => ({ p: Math.round(m.p), c: Math.round(m.c), f: Math.round(m.f), kcal: Math.round(m.kcal) });

/** The day types of the file that have usable macros, in file order. A type without a text id or with a negative or unreadable macro is left out. */
function dayTypes(settings: Obj): readonly DayType[] {
  const out: DayType[] = [];
  for (const t of listOf(field(settings, "types"))) {
    if (!isObj(t)) continue;
    const id = field(t, "id");
    const p = numberOf(field(t, "p"));
    const c = numberOf(field(t, "c"));
    const f = numberOf(field(t, "f"));
    if (!isLegacyId(id) || p === null || c === null || f === null || p < 0 || c < 0 || f < 0) continue;
    out.push({ id, name: (textOf(field(t, "name")) ?? "").trim().slice(0, 40), p, c, f });
  }
  return out;
}

/**
 * `computeTargets(type, level)` of the old Engine, unrounded: the level's percentage (not on rest days) moves the energy of the
 * type's base, split between carbs (`carbShare`) and fat; neither goes below 0.
 */
function dayMacros(type: DayType, pct: number, carbShare: number): Macros {
  const base = 4 * type.p + 4 * type.c + 9 * type.f;
  const delta = (base * (type.id === "rest" ? 0 : pct)) / 100;
  const share = clamp(carbShare, 0, 100) / 100;
  const c = Math.max(0, type.c + (delta * share) / 4);
  const f = Math.max(0, type.f + (delta * (1 - share)) / 9);
  return { p: type.p, c, f, kcal: 4 * type.p + 4 * c + 9 * f };
}

/** The number a candidate can be written as: positive energy, every figure within the limit of the record. */
function usable(m: Macros): boolean {
  return [m.p, m.c, m.f, m.kcal].every((v) => Number.isFinite(v) && v >= 0 && v <= NUTRITION_TARGET_LIMIT) && m.kcal > 0;
}

/**
 * The targets the person can choose from. Pure. The week's average follows the weekly schedule day by day as the old Engine
 * computed each day (type, level, `carbShare`); the unrounded values are averaged and rounded once. Each type is offered at its
 * base (no level), the same figures the old settings screen showed for it.
 */
export function legacyTargetCandidates(settings: unknown): { readonly candidates: readonly LegacyTargetCandidate[]; readonly smart: boolean } {
  if (!isObj(settings)) return { candidates: [], smart: false };
  if (sub(sub(settings, "fit"), "targetMode") === "smart") return { candidates: [], smart: true };
  const types = dayTypes(settings);
  const first = types[0];
  if (first === undefined) return { candidates: [], smart: false };
  const levels = listOf(field(settings, "intensity"));
  const carbShare = numberOf(field(settings, "carbShare")) ?? DEFAULT_CARB_SHARE;
  const schedule = field(settings, "schedule");

  const days: Macros[] = WEEKDAYS.map((day) => {
    const entry = isObj(schedule) && isObj(field(schedule, day)) ? (field(schedule, day) as Obj) : DEFAULT_SCHEDULE[day];
    const typeId = isObj(entry) && "t" in entry ? field(entry, "t") : DEFAULT_SCHEDULE[day].t;
    // The old Engine fell back to the first type for an id it did not know (`typeById`) and to a level of 0 % for an unknown level.
    const type = types.find((t) => t.id === typeId) ?? first;
    const level = numberOf(isObj(entry) ? field(entry, "i") : null);
    const levelRow = level === null ? undefined : levels[level];
    const pct = isObj(levelRow) ? (numberOf(field(levelRow, "pct")) ?? 0) : 0;
    return dayMacros(type, pct, carbShare);
  });
  const mean = (pick: (m: Macros) => number): number => days.reduce((sum, m) => sum + pick(m), 0) / days.length;

  const candidates: LegacyTargetCandidate[] = [];
  const week = roundMacros({ p: mean((m) => m.p), c: mean((m) => m.c), f: mean((m) => m.f), kcal: mean((m) => m.kcal) });
  if (usable(week)) candidates.push({ id: "week", kind: "week", name: "", kcal: week.kcal, protein: week.p, carbs: week.c, fat: week.f });
  for (const type of types) {
    const m = roundMacros(dayMacros(type, 0, carbShare));
    if (usable(m) && !candidates.some((c) => c.id === `type:${type.id}`)) candidates.push({ id: `type:${type.id}`, kind: "type", name: type.name, kcal: m.kcal, protein: m.p, carbs: m.c, fat: m.f });
  }
  return { candidates, smart: false };
}

/**
 * The data of the `nutrition_targets` record for a candidate: a figure above 0 becomes a limit whose minimum is Engine's value
 * and whose maximum is that value plus the tolerance, rounded to the unit and within the record limit (0 % gives min = max);
 * 0 is no limit (null is not 0).
 */
export function targetsDataOf(candidate: LegacyTargetCandidate, tolerancePercent?: number): Json {
  const tolerance = toleranceOf(tolerancePercent);
  const limits: NutritionLimits = {};
  const point = (v: number) => ({ min: v, max: Math.max(v, Math.min(NUTRITION_TARGET_LIMIT, Math.round((v * (100 + tolerance)) / 100))) });
  if (candidate.kcal > 0) limits.kcal = point(candidate.kcal);
  if (candidate.protein > 0) limits.protein = point(candidate.protein);
  if (candidate.carbs > 0) limits.carbs = point(candidate.carbs);
  if (candidate.fat > 0) limits.fat = point(candidate.fat);
  return nutritionTargetsToData({ limits, kcalSource: "declared" });
}

/** The legacy path of the targets record. */
export const LEGACY_TARGETS_PATH = "settings/targets";

/** Settings keys read into the quarantine groups below; a key in none of them goes to «other». */
const GROUPS: readonly { readonly id: string; readonly keys: readonly string[] }[] = [
  { id: "targets", keys: ["weight", "goal", "types", "schedule", "intensity", "carbShare"] },
  { id: "meals", keys: ["meals"] },
  { id: "preferences", keys: ["diet", "avoid", "cuisines", "variety", "step", "doses", "shopPrefs"] },
  { id: "energy", keys: ["fit"] },
];

/** The reason of each group (one English line, mapped to a code in the report rules). */
function reasonOf(group: string, offer: LegacySettingsOffer): string {
  switch (group) {
    case "targets":
      if (offer.smart) return "daily targets per day type: the old Engine computed them day by day (smart mode), so there is no fixed table to choose from";
      return offer.chosen === null
        ? "daily targets per day type: Sinew keeps one daily target and none was chosen in the preview"
        : "daily targets per day type: Sinew keeps the one daily target chosen in the preview, the full table stays here";
    case "meals":
      return "meal slots and their shares of the day: Sinew has no stored field for them yet";
    case "preferences":
      return "food preferences (diet, foods to avoid, cuisines, variety, remembered doses): Sinew has no stored field for them yet";
    case "energy":
      return "energy and training parameters of the old formulas: Sinew calculates from its own formula registry, so they are not imported";
    default:
      return "other settings of the old Engine (interface switches, integrations without their keys): no Sinew field";
  }
}

/**
 * Reads the settings that are left after the secrets, the removed features and the profile have been taken out (`clean`):
 * imports the chosen target (if any) and quarantines each group of what remains with its own reason.
 */
export function importSettingsRest(
  b: LegacyPlanBuilder,
  clean: Readonly<Record<string, unknown>>,
  original: unknown,
  choice: string | undefined,
  tolerance?: number,
): LegacySettingsOffer {
  const { candidates, smart } = legacyTargetCandidates(original);
  const picked = choice === undefined || choice === "none" ? undefined : candidates.find((c) => c.id === choice);
  if (choice !== undefined && choice !== "none" && picked === undefined) b.warn(LEGACY_TARGETS_PATH, "the chosen daily target is not among the ones this file offers: nothing imported");
  const tolerancePercent = toleranceOf(tolerance);
  const offer: LegacySettingsOffer = { candidates, chosen: picked === undefined ? null : picked.id, smart, tolerancePercent };
  if (picked !== undefined) b.add("nutrition_targets", LEGACY_TARGETS_PATH, targetsDataOf(picked, tolerancePercent), pickTargets(original), NUTRITION_TARGETS_ID);

  const buckets = new Map<string, Record<string, unknown>>();
  for (const [key, value] of entriesOf(clean)) {
    const group = GROUPS.find((g) => g.keys.includes(key))?.id ?? "other";
    const bucket = buckets.get(group) ?? {};
    // A fresh object per group, set by defineProperty: a hostile key like __proto__ is data, never a prototype.
    Object.defineProperty(bucket, key, { value, enumerable: true, writable: true, configurable: true });
    buckets.set(group, bucket);
  }
  for (const group of [...GROUPS.map((g) => g.id), "other"]) {
    const bucket = buckets.get(group);
    if (bucket !== undefined) b.quarantined(`settings#${group}`, reasonOf(group, offer), withoutSecretValues(bucket));
  }
  return offer;
}

/** The part of the settings the target table comes from (the original of the imported record, kept in its mark). */
function pickTargets(settings: unknown): unknown {
  return Object.fromEntries(entriesOf(settings).filter(([k]) => GROUPS[0]?.keys.includes(k) === true));
}
