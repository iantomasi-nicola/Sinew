import { autoPlan, type AutoPlanError, type AutoPlanFoodCandidate, type AutoPlanPart, type AutoPlanSlot } from "./autoplan";
import { isIsoDate, type IsoDate } from "./calendar";
import type { MealLogEntry } from "./checkin";
import { nutrientsOf, type Food, type FoodRole } from "./food";
import type { HabitWindow } from "./habits";
import { dayTotals, planItemNutrients, createPlanItem, type NutrientTarget, type PlanItem } from "./mealplan";
import { NUTRIENT_KEYS, type NutrientAmounts, type NutrientKey } from "./nutrition";
import { createQuantity, type Unit } from "./quantity";
import type { Recipe } from "./recipe";
import { err, ok, type Result } from "./result";

/**
 * «Fill the gaps» towards the LIMITS of the day: the empty meals of some days get foods from the athlete's library, portioned
 * towards the day's limits by `autoPlan` (source `targets`), and then cut so that NO maximum is ever passed. The guarantees,
 * each one checked by a property test:
 *
 * - never above a limit: after the filling, every nutrient with a maximum is at or below it (no tolerance), on every day
 *   filled; a day whose existing plan already lacks the datum of a limited nutrient is not filled (its total is unknown);
 * - portions inside the range: each portion is inside the food's stated range, or the declared range for its role;
 * - deterministic: the same input and seed give the same proposal;
 * - idempotent: filling a plan that already holds a previous filling proposes nothing.
 *
 * Nothing is invented silently: a food without a role is not used; a food lacking the datum of a limited nutrient is not used
 * (unknown is not zero); a food without a stated range uses the range of its role, and the result says which foods did.
 * The numbers below are ENGINEERING defaults (shares of the day, portion ranges, rounding), not physiological coefficients:
 * they are listed in `docs/PRODUCT_SPEC.md` and the screen states them.
 */

/** Share of the day of each meal, in percent, when the plan says nothing about it (decision of 11/11/2026). */
export const FILL_SLOT_SHARES: Readonly<Record<string, number>> = Object.freeze({ breakfast: 25, snack: 10, lunch: 35, "afternoon-snack": 10, dinner: 20 });
/** Share of a meal the defaults do not know (a label the athlete made up): the size of a snack. */
export const FILL_OTHER_SHARE = 10;

/** Labels of the same meal in Italian and English, read without case. */
const SLOT_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  colazione: "breakfast",
  spuntino: "snack",
  pranzo: "lunch",
  merenda: "afternoon-snack",
  "afternoon snack": "afternoon-snack",
  cena: "dinner",
});

/** What a meal is made of: one food per part, the roles a part accepts. A meal with no candidate for a part simply has one food less. */
const SLOT_PARTS: Readonly<Record<string, readonly AutoPlanPart[]>> = Object.freeze({
  breakfast: [{ roles: ["C"] }, { roles: ["D", "P"] }, { roles: ["R"] }],
  snack: [{ roles: ["R", "S", "D"] }],
  "afternoon-snack": [{ roles: ["R", "S", "D"] }],
  lunch: [{ roles: ["P"] }, { roles: ["C"] }, { roles: ["V"] }, { roles: ["F"] }],
  dinner: [{ roles: ["P"] }, { roles: ["C"] }, { roles: ["V"] }, { roles: ["F"] }],
});
const OTHER_PARTS: readonly AutoPlanPart[] = [{ roles: ["P"] }, { roles: ["C"] }, { roles: ["V"] }];

/**
 * The range of one portion assumed for a food that has a role but no stated range, in its basis (g or ml). Prudent, ordinary
 * kitchen portions, declared as such on screen: the athlete states the food's own range in the food sheet to change it.
 */
export const FILL_ROLE_PORTIONS: Readonly<Record<FoodRole, Readonly<{ min: number; max: number }>>> = Object.freeze({
  P: { min: 80, max: 200 },
  C: { min: 40, max: 120 },
  V: { min: 100, max: 300 },
  F: { min: 5, max: 15 },
  R: { min: 80, max: 200 },
  D: { min: 100, max: 250 },
  S: { min: 15, max: 40 },
});

/** Grams (or millilitres) a portion counted by its basis is rounded to. Pieces and packs are whole. */
export const FILL_ROUNDING_STEP = 5;

export type FillSkipReason =
  /** The food lacks the value of a nutrient that has a limit (or of energy): its total would be unknown. */
  | "missing-data"
  /** The range holds no portion once rounded (e.g. 12–13 g with a 5 g step). */
  | "portion-unusable";

export type FillCandidate = Readonly<{
  foodId: string;
  role: FoodRole;
  unit: Unit;
  min: number;
  max: number;
  /** `stated` by the athlete on the food, or `assumed` from the role (`FILL_ROLE_PORTIONS`). */
  portion: "stated" | "assumed";
}>;

export type FillCandidates = Readonly<{
  used: readonly FillCandidate[];
  skipped: readonly Readonly<{ foodId: string; reason: FillSkipReason }>[];
  /** Foods with no role: never used, only counted. */
  withoutRole: number;
}>;

export type FillShare = Readonly<{ slot: string; share: number; source: "plan" | "default" }>;

export type FillDay = Readonly<{
  day: IsoDate;
  /** `missing-data`: the existing plan of the day lacks the datum of a limited nutrient, so it was not filled. */
  status: "filled" | "nothing-added" | "missing-data";
  /** Meals of the day that got something. */
  filled: readonly string[];
  /** Meals still empty after the filling (no food fitted, or no room left under the limits). */
  empty: readonly string[];
  /** Portions were cut (or entries dropped) to stay under a maximum. */
  trimmed: boolean;
  /** Limited nutrients whose maximum the day passed BEFORE the filling (nothing was added that carries them). */
  alreadyOver: readonly NutrientKey[];
}>;

export type FillLimitsInput = Readonly<{
  /** The days to fill (the caller leaves out the past). */
  days: readonly IsoDate[];
  /** The meal labels, in the order of the day. */
  slots: readonly string[];
  /** The person's limits; at least one bound. */
  limits: Partial<Record<NutrientKey, NutrientTarget>>;
  foods: ReadonlyMap<string, Food>;
  recipes: ReadonlyMap<string, Recipe>;
  /** The current plan; never changed: the result lists the entries to add. */
  plan: readonly PlanItem[];
  /** Ids for the new entries, used in order; never generated here. Spare ones are not used. */
  newIds: readonly string[];
  seed: number;
  /** The days the plan is read to find the share of each meal (default: the whole plan). */
  shareWindow?: HabitWindow;
  /** What was logged: the usual foods of a meal are preferred (never required). */
  habits?: Readonly<{ log: readonly MealLogEntry[]; window: HabitWindow }>;
  excludedFoods?: readonly string[];
}>;

export type FillLimitsError = AutoPlanError | "no-limits";

export type FillLimitsResult = Readonly<{
  entries: readonly PlanItem[];
  days: readonly FillDay[];
  candidates: FillCandidates;
  shares: readonly FillShare[];
}>;

const floor = (x: number): number => {
  const t = x - (x % 1);
  return x < 0 && t !== x ? t - 1 : t;
};
const ceil = (x: number): number => -floor(-x);
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const EPS = 1e-9;

const canonicalSlot = (slot: string): string => {
  const s = slot.trim().toLowerCase();
  return SLOT_ALIASES[s] ?? s;
};
const defaultShare = (slot: string): number => FILL_SLOT_SHARES[canonicalSlot(slot)] ?? FILL_OTHER_SHARE;
const partsOf = (slot: string): readonly AutoPlanPart[] => SLOT_PARTS[canonicalSlot(slot)] ?? OTHER_PARTS;

/** Keys with a bound; `capped`: keys with a maximum. */
function limitKeys(limits: Partial<Record<NutrientKey, NutrientTarget>>): { bounded: NutrientKey[]; capped: NutrientKey[] } {
  const bounded = NUTRIENT_KEYS.filter((k) => limits[k]?.min !== undefined || limits[k]?.max !== undefined);
  const capped = NUTRIENT_KEYS.filter((k) => limits[k]?.max !== undefined);
  return { bounded, capped };
}

/**
 * The foods the filling may use, in id order: each food with a role, every limited nutrient (and energy) known, and a range
 * that holds at least one rounded portion. `limited` are the nutrients with a bound.
 */
export function fillCandidates(foods: ReadonlyMap<string, Food>, limited: readonly NutrientKey[], excluded: readonly string[] = []): FillCandidates {
  const used: FillCandidate[] = [];
  const skipped: { foodId: string; reason: FillSkipReason }[] = [];
  let withoutRole = 0;
  const out = new Set(excluded);
  const needed = [...new Set<NutrientKey>(["kcal", ...limited])];
  for (const food of [...foods.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    if (food.role === null) {
      withoutRole += 1;
      continue;
    }
    if (out.has(food.id)) continue;
    if (needed.some((k) => food.per100[k] === null)) {
      skipped.push({ foodId: food.id, reason: "missing-data" });
      continue;
    }
    const stated = food.portion;
    const unit: Unit = stated === null ? food.basis : stated.min.unit;
    const range = stated === null ? FILL_ROLE_PORTIONS[food.role] : { min: stated.min.amount, max: stated.max.amount };
    const step = unit === food.basis ? FILL_ROUNDING_STEP : 1;
    const min = ceil(range.min / step - EPS) * step;
    const max = floor(range.max / step + EPS) * step;
    if (!(min > 0) || min > max) {
      skipped.push({ foodId: food.id, reason: "portion-unusable" });
      continue;
    }
    used.push({ foodId: food.id, role: food.role, unit, min, max, portion: stated === null ? "assumed" : "stated" });
  }
  return { used, skipped, withoutRole };
}

/**
 * The share of the day of each meal. The meals the plan already holds (in `window`) share their part of the defaults in
 * proportion to the energy planned in them on average (per day that has them); the other meals keep the default
 * (`FILL_SLOT_SHARES`, 25/10/35/10/20 % for breakfast, snack, lunch, afternoon snack, dinner). Energy unknown counts as nothing known.
 */
export function fillShares(
  slots: readonly string[],
  plan: readonly PlanItem[],
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
  window?: HabitWindow,
): readonly FillShare[] {
  const labels = [...new Set(slots.map((s) => s.trim()))];
  const perDay = new Map<string, Map<IsoDate, number>>();
  for (const item of plan) {
    const label = item.slot.trim();
    if (!labels.includes(label)) continue;
    if (window !== undefined && (item.day < window.from || item.day > window.to)) continue;
    const n = planItemNutrients(item, foods, recipes);
    const kcal = n.ok ? n.value.kcal : null;
    if (kcal === null) continue;
    const days = perDay.get(label) ?? new Map<IsoDate, number>();
    days.set(item.day, (days.get(item.day) ?? 0) + kcal);
    perDay.set(label, days);
  }
  const mean = new Map<string, number>();
  for (const [label, days] of perDay) {
    const sum = [...days.values()].reduce((a, x) => a + x, 0);
    if (sum > 0) mean.set(label, sum / days.size);
  }
  const observedMass = labels.filter((l) => mean.has(l)).reduce((a, l) => a + defaultShare(l), 0);
  const observedEnergy = [...mean.values()].reduce((a, x) => a + x, 0);
  return labels.map((slot) => {
    const m = mean.get(slot);
    return m === undefined ? { slot, share: defaultShare(slot), source: "default" as const } : { slot, share: (m / observedEnergy) * observedMass, source: "plan" as const };
  });
}

function validLimits(limits: Partial<Record<NutrientKey, NutrientTarget>>): boolean {
  return NUTRIENT_KEYS.every((k) => {
    const t = limits[k];
    if (t === undefined) return true;
    if (t.min !== undefined && (!finite(t.min) || t.min < 0)) return false;
    if (t.max !== undefined && (!finite(t.max) || t.max < 0)) return false;
    return !(t.min !== undefined && t.max !== undefined && t.min > t.max);
  });
}

/**
 * What the solver aims at. A range: its middle. A minimum: at least it. A maximum of ENERGY alone: the maximum itself (the
 * budget of the day is meant to be used; the cut keeps it from being passed). A maximum of anything else: only a ceiling.
 */
function aimOf(limits: Partial<Record<NutrientKey, NutrientTarget>>): Partial<Record<NutrientKey, NutrientTarget>> {
  const aim: Partial<Record<NutrientKey, NutrientTarget>> = {};
  for (const k of NUTRIENT_KEYS) {
    const t = limits[k];
    if (t === undefined || (t.min === undefined && t.max === undefined)) continue;
    aim[k] = k === "kcal" && t.min === undefined && t.max !== undefined ? { min: t.max, max: t.max } : t;
  }
  return aim;
}

type Portion = { item: PlanItem; readonly per: NutrientAmounts; readonly lo: number; readonly step: number; q: number };

/**
 * Cuts the new entries of one day until every maximum holds: the nutrient furthest above its maximum (relative) is brought
 * down by lowering the entry that brings most of it, to the rounded portion that fits or its minimum; an entry already at its
 * minimum is dropped. Every step lowers a portion or drops an entry, so it ends. Deterministic: ties go to the earlier entry.
 */
function trimDay(
  day: IsoDate,
  fixed: readonly PlanItem[],
  added: Portion[],
  limits: Partial<Record<NutrientKey, NutrientTarget>>,
  capped: readonly NutrientKey[],
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
): Result<{ kept: Portion[]; trimmed: boolean }, FillLimitsError> {
  let portions = [...added];
  let trimmed = false;
  for (;;) {
    const totals = dayTotals([...fixed, ...portions.map((p) => p.item)], day, foods, recipes);
    if (!totals.ok) return totals;
    let worst: NutrientKey | null = null;
    let worstExcess = 0;
    for (const k of capped) {
      const max = limits[k]?.max as number;
      const excess = totals.value.nutrients[k].total - max;
      const relative = excess / (max > 1 ? max : 1);
      if (excess > 0 && (worst === null || relative > worstExcess)) {
        worst = k;
        worstExcess = relative;
      }
    }
    if (worst === null) return ok({ kept: portions, trimmed });
    trimmed = true;
    const key = worst;
    const excess = totals.value.nutrients[key].total - (limits[key]?.max as number);
    let index = -1;
    let most = 0;
    portions.forEach((p, i) => {
      const brings = (p.per[key] ?? 0) * p.q;
      if (brings > most) {
        most = brings;
        index = i;
      }
    });
    // The day was over before the filling, and nothing new carries the nutrient: drop every new entry that carries anything.
    if (index < 0) return ok({ kept: [], trimmed });
    const p = portions[index] as Portion;
    const coefficient = p.per[key] ?? 0;
    let q = floor((p.q - excess / coefficient) / p.step) * p.step;
    if (q >= p.q) q = p.q - p.step;
    if (p.q > p.lo + EPS && q < p.lo) q = p.lo;
    if (q < p.lo - EPS) {
      portions = portions.filter((_, i) => i !== index);
      continue;
    }
    const remade = remake(p.item, q);
    if (!remade.ok) return remade;
    portions[index] = { ...p, item: remade.value, q };
  }
}

function remake(item: PlanItem, q: number): Result<PlanItem, FillLimitsError> {
  if (item.ref.kind !== "food") return ok(item);
  const quantity = createQuantity(q, item.ref.quantity.unit);
  if (!quantity.ok) return err("invalid-quantity");
  return createPlanItem({ id: item.id, day: item.day, slot: item.slot, ref: { ...item.ref, quantity: quantity.value } });
}

/** A day whose existing plan has every limited maximum fully known (its total is not a lower bound). */
function knownDay(plan: readonly PlanItem[], day: IsoDate, capped: readonly NutrientKey[], foods: ReadonlyMap<string, Food>, recipes: ReadonlyMap<string, Recipe>): Result<boolean, FillLimitsError> {
  const totals = dayTotals(plan, day, foods, recipes);
  if (!totals.ok) return totals;
  return ok(capped.every((k) => totals.value.nutrients[k].coverage >= 1));
}

/**
 * Fills the empty meals of `days` towards the limits and returns the entries to add (the plan itself is untouched). It repeats
 * «plan the empty meals, cut what passes a maximum» until a round adds nothing: every round that adds something fills a meal
 * for good, so it ends, and on its result a new filling has nothing to add (idempotent).
 */
export function fillTowardLimits(input: FillLimitsInput): Result<FillLimitsResult, FillLimitsError> {
  if (!validLimits(input.limits)) return err("invalid-target");
  if (input.days.some((d) => !isIsoDate(d))) return err("invalid-day");
  const { bounded, capped } = limitKeys(input.limits);
  if (bounded.length === 0) return err("no-limits");
  const days = [...new Set(input.days)].sort();
  const labels = [...new Set(input.slots.map((s) => s.trim()).filter((s) => s !== ""))];
  const candidates = fillCandidates(input.foods, bounded, input.excludedFoods);
  const shares = fillShares(labels, input.plan, input.foods, input.recipes, input.shareWindow);
  const slots: AutoPlanSlot[] = shares.map((s) => ({ slot: s.slot, share: s.share, parts: partsOf(s.slot) }));
  const auto: AutoPlanFoodCandidate[] = candidates.used.map((c) => ({ kind: "food", foodId: c.foodId, roles: [c.role], unit: c.unit, min: c.min, max: c.max }));
  const byFood = new Map(candidates.used.map((c) => [c.foodId, c]));
  const aim = aimOf(input.limits);

  const missing = new Set<IsoDate>();
  const alreadyOver = new Map<IsoDate, NutrientKey[]>();
  for (const day of days) {
    const known = knownDay(input.plan, day, capped, input.foods, input.recipes);
    if (!known.ok) return known;
    if (!known.value) missing.add(day);
    const before = dayTotals(input.plan, day, input.foods, input.recipes);
    if (!before.ok) return before;
    alreadyOver.set(day, capped.filter((k) => before.value.nutrients[k].total > (input.limits[k]?.max as number)));
  }
  const fillable = days.filter((d) => !missing.has(d));

  let current = [...input.plan];
  const entries: PlanItem[] = [];
  const trimmedDays = new Set<IsoDate>();
  let used = 0;
  const rounds = fillable.length * labels.length + 1;
  for (let round = 0; round < rounds && fillable.length > 0 && labels.length > 0 && auto.length > 0; round += 1) {
    const planned = autoPlan({
      days: fillable,
      slots,
      targets: aim,
      targetOptions: { tolerance: 0, minimumCoverage: 1 },
      foods: input.foods,
      recipes: input.recipes,
      candidates: auto,
      existing: current,
      mode: "fill",
      source: "targets",
      newIds: input.newIds.slice(used),
      seed: input.seed,
      rounding: { step: FILL_ROUNDING_STEP, servingsStep: 0.5 },
      variety: { maxPerDay: 1, maxConsecutiveDays: 3 },
      ...(input.habits === undefined ? {} : { habits: input.habits }),
      ...(input.excludedFoods === undefined ? {} : { preferences: { excludedFoods: input.excludedFoods } }),
    });
    if (!planned.ok) return planned;
    used += planned.value.report.added.length;
    const added = new Set(planned.value.report.added);
    const fresh = planned.value.items.filter((i) => added.has(i.id));
    const kept: PlanItem[] = [];
    for (const day of fillable) {
      const portions: Portion[] = [];
      for (const item of fresh) {
        if (item.day !== day || item.ref.kind !== "food") continue;
        const food = input.foods.get(item.ref.foodId);
        const c = byFood.get(item.ref.foodId);
        if (food === undefined || c === undefined) return err("unknown-food");
        const one = createQuantity(1, c.unit);
        if (!one.ok) return err("invalid-quantity");
        const per = nutrientsOf(food, one.value);
        if (!per.ok) return err("conversion-required");
        portions.push({ item, per: per.value, lo: c.min, step: c.unit === food.basis ? FILL_ROUNDING_STEP : 1, q: item.ref.quantity.amount });
      }
      if (portions.length === 0) continue;
      const cut = trimDay(day, current, portions, input.limits, capped, input.foods, input.recipes);
      if (!cut.ok) return cut;
      if (cut.value.trimmed) trimmedDays.add(day);
      kept.push(...cut.value.kept.map((p) => p.item));
    }
    if (kept.length === 0) break;
    current = [...current, ...kept];
    entries.push(...kept);
  }

  const report: FillDay[] = days.map((day) => {
    const mine = entries.filter((e) => e.day === day);
    const filled = labels.filter((l) => mine.some((e) => e.slot.trim() === l));
    const empty = labels.filter((l) => !current.some((i) => i.day === day && i.slot.trim() === l));
    return {
      day,
      status: missing.has(day) ? "missing-data" : mine.length > 0 ? "filled" : "nothing-added",
      filled,
      empty,
      trimmed: trimmedDays.has(day),
      alreadyOver: alreadyOver.get(day) ?? [],
    };
  });
  return ok({ entries, days: report, candidates, shares });
}
