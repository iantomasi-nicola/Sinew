import { isIsoDate, toDayNumber, addDays, type IsoDate } from "./calendar";
import type { MealLogEntry } from "./checkin";
import { nutrientsOf, type Food } from "./food";
import { habitFrequencies, habitsForSlot, type HabitWindow } from "./habits";
import { indexLedger, type FoodStockSpec, type LedgerIndex, type StockMovement } from "./ledger";
import {
  createPlanItem,
  dayTotals,
  planItemNutrients,
  targetDeltas,
  toPlannedConsumption,
  type DayTotals,
  type NutrientTarget,
  type PlanError,
  type PlanItem,
  type PlanRef,
  type TargetDelta,
  type TargetOptions,
} from "./mealplan";
import { NUTRIENT_KEYS, type NutrientAmounts, type NutrientKey } from "./nutrition";
import { projectEach } from "./projection";
import { createQuantity, type Unit } from "./quantity";
import type { Recipe } from "./recipe";
import { err, ok, type Result } from "./result";

/**
 * The auto-plan: fills empty meals of a range of days with foods and recipes from the athlete's library, then moves the
 * quantities towards the day's targets with a bounded least-squares solver. Pure and deterministic: the only «chance»
 * is a pseudo-random stream drawn from the integer `seed` the caller passes, so the same input and seed always give the
 * same plan. It decides no physiological number: slot shares, targets, quantity limits and preference weights are all
 * data from the caller. It never pretends: what cannot be reached or measured is said in the report.
 */

/** The roles of the old Engine: protein, carb, vegetable, fat, fruit, dairy, snack. */
export const FOOD_ROLES = ["P", "C", "V", "F", "R", "D", "S"] as const;
export type FoodRole = (typeof FOOD_ROLES)[number];

/** One component of a meal: one food (or recipe) with one of these roles. `chance` (0–1] makes it optional. */
export type AutoPlanPart = Readonly<{ roles: readonly FoodRole[]; chance?: number }>;

/** A meal to plan: its label, its share of the day (a user parameter, any positive number: shares are normalised) and its parts. */
export type AutoPlanSlot = Readonly<{ slot: string; share: number; parts: readonly AutoPlanPart[] }>;

/**
 * A food the planner may use. `unit` is the food's basis (`g`/`ml`, rounded to `rounding.step`) or `piece`/`pack`
 * (whole numbers, the food must declare its size). `min`/`max` are the limits of one portion in that unit.
 * `slots` limits the meals it can go in (all when absent).
 */
export type AutoPlanFoodCandidate = Readonly<{
  kind: "food";
  foodId: string;
  roles: readonly FoodRole[];
  unit: Unit;
  min: number;
  max: number;
  slots?: readonly string[];
}>;

/** A recipe the planner may use, in servings (`min`/`max`, rounded to `rounding.servingsStep`), covering `roles`. */
export type AutoPlanRecipeCandidate = Readonly<{
  kind: "recipe";
  recipeId: string;
  roles: readonly FoodRole[];
  min: number;
  max: number;
  slots?: readonly string[];
}>;

export type AutoPlanCandidate = AutoPlanFoodCandidate | AutoPlanRecipeCandidate;

/**
 * Variety limits. A food counts once for each entry that uses it on a day, directly or as a recipe ingredient.
 * `maxPerDayByRole` overrides `maxPerDay` for the foods with that role (the strictest of a food's roles applies).
 * `maxConsecutiveDays` is the longest run of consecutive days a food or recipe may appear on.
 */
export type AutoPlanVariety = Readonly<{
  maxPerDay: number;
  maxPerDayByRole?: Partial<Record<FoodRole, number>>;
  maxConsecutiveDays: number;
}>;

export type AutoPlanPreferences = Readonly<{
  favouriteFoods?: readonly string[];
  favouriteRecipes?: readonly string[];
  /** Never planned; an excluded food also excludes the recipes that contain it. */
  excludedFoods?: readonly string[];
  excludedRecipes?: readonly string[];
}>;

/** Multipliers of the pick weight. Preferences, not physiology; defaults in `AUTOPLAN_DEFAULTS.weights`. */
export type AutoPlanWeights = Readonly<{
  /** Factor for a favourite. */
  favourite: number;
  /** Weight is multiplied by `1 + habitSlot × s`, s = how often it is eaten in this meal relative to the most eaten (0–1). */
  habitSlot: number;
  /** Same with how often it is eaten at all in the window. */
  habitAny: number;
  /** Weight is multiplied by `1 + pantry × p`, p = share of the food (or of the recipe's ingredients) still at home. */
  pantry: number;
  /** Factor for what the meal had before a «replace» (a new plan should differ). */
  previous: number;
}>;

export type AutoPlanSolverOptions = Readonly<{
  /** Most sweeps of coordinate descent. */
  iterations: number;
  /** Converged when no quantity moves more than this share of its range in a sweep. */
  tolerance: number;
  /** Pull towards the starting portion, relative to its size; keeps the solution unique and portions sensible. */
  regularization: number;
  /** Food choices tried per meal; the one closest to the meal's share of the targets wins. */
  trials: number;
  /** Relative importance of each targeted nutrient (default 1). */
  nutrientWeights: Partial<Record<NutrientKey, number>>;
}>;

export type AutoPlanInput = Readonly<{
  days: readonly IsoDate[];
  slots: readonly AutoPlanSlot[];
  /** Day targets (from the athlete or the scientific register); `targetsByDay` overrides them on single days. */
  targets: Partial<Record<NutrientKey, NutrientTarget>>;
  targetsByDay?: ReadonlyMap<IsoDate, Partial<Record<NutrientKey, NutrientTarget>>>;
  targetOptions: TargetOptions;
  foods: ReadonlyMap<string, Food>;
  recipes: ReadonlyMap<string, Recipe>;
  candidates: readonly AutoPlanCandidate[];
  /** The current plan; returned with the changes. */
  existing: readonly PlanItem[];
  /** `fill`: a meal with anything in it stays as it is. `replace`: unlocked, uneaten items of the meals are replanned. */
  mode: "fill" | "replace";
  /** `targets`: choose and portion to hit the targets. `habits`: what the athlete usually has in that meal, as logged, no calculation. */
  source: "targets" | "habits";
  /** Ids for the new items, used in order. Never generated here. */
  newIds: readonly string[];
  seed: number;
  /** `step` in g/ml for foods counted by their basis, `servingsStep` for recipes. */
  rounding: Readonly<{ step: number; servingsStep: number }>;
  variety: AutoPlanVariety;
  /** Items already eaten: never removed, even by `replace`; their meal is planned around them. */
  eaten?: readonly string[];
  preferences?: AutoPlanPreferences;
  habits?: Readonly<{ log: readonly MealLogEntry[]; window: HabitWindow }>;
  /** What is at home: food still in stock on a day (after the plan so far) is preferred. */
  pantry?: Readonly<{
    today: IsoDate;
    specs: readonly FoodStockSpec[];
    movements: readonly StockMovement[];
    fulfilled?: ReadonlyMap<string, string>;
  }>;
  weights?: Partial<AutoPlanWeights>;
  solver?: Partial<AutoPlanSolverOptions>;
}>;

export const AUTOPLAN_DEFAULTS: Readonly<{ weights: AutoPlanWeights; solver: AutoPlanSolverOptions }> = Object.freeze({
  weights: Object.freeze({ favourite: 2, habitSlot: 2, habitAny: 0.5, pantry: 2, previous: 0.1 }),
  solver: Object.freeze({ iterations: 200, tolerance: 1e-6, regularization: 0.015, trials: 12, nutrientWeights: Object.freeze({}) }),
});

export type AutoPlanError =
  | PlanError
  | "no-days"
  | "duplicate-slot"
  | "invalid-share"
  | "invalid-part"
  | "invalid-candidate"
  | "duplicate-candidate"
  | "invalid-target"
  | "invalid-seed"
  | "invalid-step"
  | "invalid-variety"
  | "invalid-option"
  | "habits-required"
  | "invalid-window"
  | "pantry-error";

export type UnreachableReason =
  /** Even every new portion at its limit cannot reach the target. */
  | "bounds"
  /** Reachable alone, but not together with the other targets (or the rounding). */
  | "trade-off"
  /** Some data is missing: the total is unknown or not reliable, so it was not aimed at. */
  | "missing-data"
  /** Nothing was planned on the day: every meal was kept. */
  | "nothing-planned"
  /** The meals follow the habits (`source: "habits"`): the targets were not aimed at. */
  | "from-habits";

export type AutoPlanDayReport = Readonly<{
  day: IsoDate;
  /** Meals planned on this day. */
  planned: readonly string[];
  /** Meals left exactly as they were (locked, or not empty in `fill`). */
  kept: readonly string[];
  totals: DayTotals;
  deltas: Partial<Record<NutrientKey, TargetDelta>>;
  /** Targeted nutrients the solver aimed at. */
  fitted: readonly NutrientKey[];
  /** Targeted nutrients not aimed at because some planned food lacks the datum. */
  notFitted: readonly NutrientKey[];
  unreachable: readonly Readonly<{ nutrient: NutrientKey; reason: UnreachableReason }>[];
  /** Parts no food could fill (no candidate left after exclusions and variety, or no habit for the meal). */
  unfilled: readonly Readonly<{ slot: string; roles: readonly FoodRole[]; reason: "no-candidate" | "no-habit" }>[];
  /** Variety rules that had to give way because nothing else fitted a part. */
  relaxed: readonly Readonly<{ slot: string; roles: readonly FoodRole[]; rule: "consecutive-days" | "per-day" }>[];
  /** The day-level solve; null when nothing was calculated (habits, or nothing to plan). */
  solver: Readonly<{ iterations: number; converged: boolean; error: number }> | null;
}>;

export type AutoPlanReport = Readonly<{
  days: readonly AutoPlanDayReport[];
  added: readonly string[];
  removed: readonly string[];
}>;

export type AutoPlanResult = Readonly<{ items: readonly PlanItem[]; report: AutoPlanReport }>;

// ---------------------------------------------------------------------------------------------
// Small numeric helpers (the domain has no Math)
// ---------------------------------------------------------------------------------------------

function floor(x: number): number {
  const t = x - (x % 1);
  return x < 0 && t !== x ? t - 1 : t;
}
const ceil = (x: number): number => -floor(-x);
const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
const abs = (x: number): number => (x < 0 ? -x : x);
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
/** Guards against floating noise in `x / step` (e.g. 0.75 / 0.25). */
const EPS = 1e-9;

/** Park–Miller «minimal standard» generator: every product stays below 2^53, so it is exact in doubles. */
const MODULUS = 2147483647;
const MULTIPLIER = 48271;
function generator(seed: number): () => number {
  let state = (((seed % (MODULUS - 1)) + (MODULUS - 1)) % (MODULUS - 1)) + 1;
  return () => {
    state = (state * MULTIPLIER) % MODULUS;
    return (state - 1) / (MODULUS - 1);
  };
}

// ---------------------------------------------------------------------------------------------
// The solver: bounded coordinate descent on a weighted least-squares objective
// ---------------------------------------------------------------------------------------------

/** `point`: squared distance from a value; `min`/`max`: squared distance only when below/above it. */
type Term = Readonly<{ key: NutrientKey; kind: "point" | "min" | "max"; value: number; weight: number }>;

type Variable = {
  readonly coefficients: NutrientAmounts;
  readonly lo: number;
  readonly hi: number;
  readonly step: number;
  /** Where the regularization pulls. */
  readonly start: number;
  q: number;
};

type Problem = Readonly<{
  terms: readonly Term[];
  fixed: Readonly<Record<NutrientKey, number>>;
  vars: readonly Variable[];
  regularization: number;
}>;

function termCost(term: Term, total: number): number {
  const d = total - term.value;
  if (term.kind === "min" && d >= 0) return 0;
  if (term.kind === "max" && d <= 0) return 0;
  return term.weight * d * d;
}

function regWeight(v: Variable, regularization: number): number {
  const s = v.start > 1 ? v.start : 1;
  return regularization / (s * s);
}

function totalOf(problem: Problem, key: NutrientKey): number {
  let total = problem.fixed[key];
  for (const v of problem.vars) total += (v.coefficients[key] ?? 0) * v.q;
  return total;
}

/** The fit to the targets only (what the report calls `error`). */
function fitError(problem: Problem): number {
  let e = 0;
  for (const term of problem.terms) e += termCost(term, totalOf(problem, term.key));
  return e;
}

function objective(problem: Problem): number {
  let e = fitError(problem);
  for (const v of problem.vars) {
    const d = v.q - v.start;
    e += regWeight(v, problem.regularization) * d * d;
  }
  return e;
}

/**
 * Exact minimum along one coordinate. The function is convex and piecewise quadratic, with breaks where a one-sided
 * term switches on; on each piece the quadratic minimum (clamped to the piece) is a candidate, and the best wins.
 */
function minimiseOne(problem: Problem, index: number): number {
  const v = problem.vars[index];
  if (v === undefined) return 0;
  type Piece = { a: number; r: number; c: number; kind: Term["kind"] };
  const pieces: Piece[] = [];
  for (const term of problem.terms) {
    const a = v.coefficients[term.key] ?? 0;
    if (!(a > 0)) continue;
    const others = totalOf(problem, term.key) - a * v.q;
    pieces.push({ a, r: term.value - others, c: term.weight, kind: term.kind });
  }
  const lambda = regWeight(v, problem.regularization);
  const points = [v.lo, v.hi];
  for (const p of pieces) {
    if (p.kind === "point") continue;
    const b = p.r / p.a;
    if (b > v.lo && b < v.hi) points.push(b);
  }
  points.sort((x, y) => x - y);
  const cost = (q: number): number => {
    let e = lambda * (q - v.start) * (q - v.start);
    for (const p of pieces) {
      const d = p.a * q - p.r;
      if ((p.kind === "min" && d >= 0) || (p.kind === "max" && d <= 0)) continue;
      e += p.c * d * d;
    }
    return e;
  };
  let best = v.q;
  let bestCost = cost(best);
  for (let i = 0; i + 1 < points.length; i += 1) {
    const from = points[i] as number;
    const to = points[i + 1] as number;
    const mid = (from + to) / 2;
    let num = lambda * v.start;
    let den = lambda;
    for (const p of pieces) {
      const d = p.a * mid - p.r;
      if ((p.kind === "min" && d >= 0) || (p.kind === "max" && d <= 0)) continue;
      num += p.c * p.a * p.r;
      den += p.c * p.a * p.a;
    }
    const q = den > 0 ? clamp(num / den, from, to) : from;
    const c = cost(q);
    if (c < bestCost) {
      best = q;
      bestCost = c;
    }
  }
  return best;
}

type SolveOutcome = Readonly<{ iterations: number; converged: boolean }>;

function solve(problem: Problem, iterations: number, tolerance: number): SolveOutcome {
  for (const v of problem.vars) v.q = clamp(v.q, v.lo, v.hi);
  if (problem.vars.length === 0) return { iterations: 0, converged: true };
  for (let it = 1; it <= iterations; it += 1) {
    let moved = 0;
    problem.vars.forEach((v, i) => {
      const q = minimiseOne(problem, i);
      const range = v.hi - v.lo > 0 ? v.hi - v.lo : 1;
      const change = abs(q - v.q) / range;
      if (change > moved) moved = change;
      v.q = q;
    });
    if (moved <= tolerance) return { iterations: it, converged: true };
  }
  return { iterations, converged: false };
}

/** Rounds every quantity to its step inside its limits, then moves one step at a time while the objective drops. */
function roundAndPolish(problem: Problem, passes: number): void {
  for (const v of problem.vars) v.q = clamp(floor(v.q / v.step + 0.5) * v.step, v.lo, v.hi);
  for (let pass = 0; pass < passes; pass += 1) {
    let improved = false;
    for (const v of problem.vars) {
      const here = objective(problem);
      const original = v.q;
      let best = original;
      let bestCost = here;
      for (const q of [original - v.step, original + v.step]) {
        if (q < v.lo - EPS || q > v.hi + EPS) continue;
        v.q = q;
        const c = objective(problem);
        if (c < bestCost - 1e-12) {
          best = q;
          bestCost = c;
        }
      }
      v.q = best;
      if (best !== original) improved = true;
    }
    if (!improved) return;
  }
}

// ---------------------------------------------------------------------------------------------
// Validation and preparation
// ---------------------------------------------------------------------------------------------

type Prepared = Readonly<{
  candidate: AutoPlanCandidate;
  key: string;
  coefficients: NutrientAmounts;
  lo: number;
  hi: number;
  step: number;
  /** Food ids it uses (itself, or the recipe's ingredients). */
  foodIds: readonly string[];
}>;

/** A treat has a key too (it never matches a candidate), so a day that holds one is still read like any other. */
const refKey = (ref: PlanRef): string => (ref.kind === "food" ? `food:${ref.foodId}` : ref.kind === "recipe" ? `recipe:${ref.recipeId}` : "free");
const blank = (s: unknown): boolean => typeof s !== "string" || s.trim() === "";
const zeroTotals = (): Record<NutrientKey, number> =>
  Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, 0])) as Record<NutrientKey, number>;

function prepareCandidate(
  c: AutoPlanCandidate,
  input: AutoPlanInput,
  probeId: string,
): Result<Prepared, AutoPlanError> {
  if (!finite(c.min) || !finite(c.max) || !(c.min > 0) || c.max < c.min) return err("invalid-candidate");
  if (!Array.isArray(c.roles) || c.roles.length === 0 || c.roles.some((r) => !(FOOD_ROLES as readonly string[]).includes(r))) {
    return err("invalid-candidate");
  }
  let step: number;
  let coefficients: NutrientAmounts;
  let foodIds: string[];
  let key: string;
  if (c.kind === "food") {
    const food = input.foods.get(c.foodId);
    if (food === undefined) return err("unknown-food");
    if (c.unit !== food.basis && c.unit !== "piece" && c.unit !== "pack") return err("invalid-candidate");
    step = c.unit === food.basis ? input.rounding.step : 1;
    const one = createQuantity(1, c.unit);
    if (!one.ok) return err("invalid-candidate");
    const per = nutrientsOf(food, one.value);
    if (!per.ok) return err(per.error === "conversion-required" ? "conversion-required" : "invalid-candidate");
    coefficients = per.value;
    foodIds = [c.foodId];
    key = `food:${c.foodId}`;
  } else {
    const recipe = input.recipes.get(c.recipeId);
    if (recipe === undefined) return err("unknown-recipe");
    step = input.rounding.servingsStep;
    const probe = createPlanItem({ id: probeId, day: input.days[0] as IsoDate, slot: "probe", ref: { kind: "recipe", recipeId: c.recipeId, servings: 1 } });
    if (!probe.ok) return probe;
    const per = planItemNutrients(probe.value, input.foods, input.recipes);
    if (!per.ok) return per;
    coefficients = per.value;
    foodIds = recipe.ingredients.map((i) => i.foodId);
    key = `recipe:${c.recipeId}`;
  }
  const lo = ceil(c.min / step - EPS) * step;
  const hi = floor(c.max / step + EPS) * step;
  if (!(lo > 0) || lo > hi + EPS) return err("invalid-candidate");
  return ok({ candidate: c, key, coefficients, lo, hi, step, foodIds });
}

function validTarget(t: NutrientTarget | undefined): boolean {
  if (t === undefined) return true;
  if (t.min !== undefined && (!finite(t.min) || t.min < 0)) return false;
  if (t.max !== undefined && (!finite(t.max) || t.max < 0)) return false;
  return !(t.min !== undefined && t.max !== undefined && t.min > t.max);
}

function validTargets(targets: Partial<Record<NutrientKey, NutrientTarget>>): boolean {
  return NUTRIENT_KEYS.every((k) => validTarget(targets[k]));
}

const positiveInt = (x: unknown): boolean => typeof x === "number" && Number.isSafeInteger(x) && x >= 1;

function validateInput(input: AutoPlanInput): AutoPlanError | null {
  if (input.days.length === 0) return "no-days";
  if (input.days.some((d) => !isIsoDate(d))) return "invalid-day";
  if (!Number.isSafeInteger(input.seed)) return "invalid-seed";
  const { step, servingsStep } = input.rounding;
  if (!finite(step) || !(step > 0) || !finite(servingsStep) || !(servingsStep > 0)) return "invalid-step";
  const v = input.variety;
  if (!positiveInt(v.maxPerDay) || !positiveInt(v.maxConsecutiveDays)) return "invalid-variety";
  if (v.maxPerDayByRole !== undefined && Object.values(v.maxPerDayByRole).some((n) => !positiveInt(n))) return "invalid-variety";
  const labels = new Set<string>();
  for (const s of input.slots) {
    if (blank(s.slot)) return "invalid-slot";
    const label = s.slot.trim();
    if (labels.has(label)) return "duplicate-slot";
    labels.add(label);
    if (!finite(s.share) || !(s.share > 0)) return "invalid-share";
    if (s.parts.length === 0) return "invalid-part";
    for (const p of s.parts) {
      if (p.roles.length === 0 || p.roles.some((r) => !(FOOD_ROLES as readonly string[]).includes(r))) return "invalid-part";
      if (p.chance !== undefined && (!finite(p.chance) || !(p.chance > 0) || p.chance > 1)) return "invalid-part";
    }
  }
  if (!validTargets(input.targets)) return "invalid-target";
  for (const [d, t] of input.targetsByDay ?? new Map()) if (!isIsoDate(d) || !validTargets(t)) return "invalid-target";
  const o = input.targetOptions;
  if (!finite(o.tolerance) || o.tolerance < 0 || !finite(o.minimumCoverage) || o.minimumCoverage < 0 || o.minimumCoverage > 1) return "invalid-option";
  for (const w of Object.values(input.weights ?? {})) if (!finite(w) || w < 0) return "invalid-option";
  const s = input.solver ?? {};
  if (s.iterations !== undefined && !positiveInt(s.iterations)) return "invalid-option";
  if (s.trials !== undefined && !positiveInt(s.trials)) return "invalid-option";
  if (s.tolerance !== undefined && (!finite(s.tolerance) || s.tolerance < 0)) return "invalid-option";
  if (s.regularization !== undefined && (!finite(s.regularization) || s.regularization < 0)) return "invalid-option";
  for (const w of Object.values(s.nutrientWeights ?? {})) if (!finite(w) || w < 0) return "invalid-option";
  if (input.source === "habits" && input.habits === undefined) return "habits-required";
  return null;
}

// ---------------------------------------------------------------------------------------------
// The working plan: items plus a per-day index of what each day uses
// ---------------------------------------------------------------------------------------------

class WorkingPlan {
  items: PlanItem[];
  private readonly uses = new Map<IsoDate, Map<string, number>>();
  constructor(items: readonly PlanItem[], private readonly recipes: ReadonlyMap<string, Recipe>) {
    this.items = [...items];
    for (const item of items) this.count(item, 1);
  }
  private keysOf(item: PlanItem): string[] {
    const ref = item.ref;
    if (ref.kind === "free") return [];
    if (ref.kind === "food") return [`food:${ref.foodId}`];
    const recipe = this.recipes.get(ref.recipeId);
    return [`recipe:${ref.recipeId}`, ...(recipe?.ingredients ?? []).map((i) => `food:${i.foodId}`)];
  }
  private count(item: PlanItem, delta: number): void {
    let day = this.uses.get(item.day);
    if (day === undefined) {
      day = new Map();
      this.uses.set(item.day, day);
    }
    for (const key of this.keysOf(item)) day.set(key, (day.get(key) ?? 0) + delta);
  }
  usesOn(day: IsoDate, key: string): number {
    return this.uses.get(day)?.get(key) ?? 0;
  }
  add(item: PlanItem): void {
    this.items.push(item);
    this.count(item, 1);
  }
  remove(id: string): void {
    const item = this.items.find((i) => i.id === id);
    if (item === undefined) return;
    this.items = this.items.filter((i) => i !== item);
    this.count(item, -1);
  }
  replace(item: PlanItem): void {
    this.items = this.items.map((i) => (i.id === item.id ? item : i));
  }
}

// ---------------------------------------------------------------------------------------------
// The planner
// ---------------------------------------------------------------------------------------------

type DayGoal = Readonly<{ terms: readonly Term[]; targeted: readonly NutrientKey[] }>;

function dayGoal(targets: Partial<Record<NutrientKey, NutrientTarget>>, weights: Partial<Record<NutrientKey, number>>): DayGoal {
  const terms: Term[] = [];
  const targeted: NutrientKey[] = [];
  for (const key of NUTRIENT_KEYS) {
    const t = targets[key];
    if (t === undefined || (t.min === undefined && t.max === undefined)) continue;
    targeted.push(key);
    const w = weights[key] ?? 1;
    // The scale makes nutrients of different size comparable; 1 only guards a zero target.
    const term = (kind: Term["kind"], value: number): Term => {
      const scale = value > 1 ? value : 1;
      return { key, kind, value, weight: w / (scale * scale) };
    };
    if (t.min !== undefined && t.max !== undefined) terms.push(term("point", (t.min + t.max) / 2));
    else if (t.min !== undefined) terms.push(term("min", t.min));
    else if (t.max !== undefined) terms.push(term("max", t.max));
  }
  return { terms, targeted };
}

/** The share `fraction` of what the day still needs after `fixed`, with the scale of the share. */
function slotTerms(terms: readonly Term[], fixed: Readonly<Record<NutrientKey, number>>, fraction: number): Term[] {
  return terms.map((t) => ({ ...t, value: fraction * (t.value - fixed[t.key]), weight: t.weight / (fraction * fraction) }));
}

type Relaxation = Readonly<{ roles: readonly FoodRole[]; rule: "consecutive-days" | "per-day" }>;
type Trial = { picks: Prepared[]; vars: Variable[]; unfilled: { roles: readonly FoodRole[] }[]; relaxed: Relaxation[]; score: number };

/**
 * Plans `days` meal by meal, in the order of `slots`. For each meal to plan: several deterministic weighted picks
 * (one candidate per part), each portioned to the meal's share of what the day still needs; the closest wins. Then the
 * new portions of the day are solved together against the day's targets, rounded and polished one step at a time.
 * Locked items, eaten items and meals kept by `fill` are never touched. Inputs are not changed.
 */
export function autoPlan(input: AutoPlanInput): Result<AutoPlanResult, AutoPlanError> {
  const invalid = validateInput(input);
  if (invalid !== null) return err(invalid);
  const weights: AutoPlanWeights = { ...AUTOPLAN_DEFAULTS.weights, ...input.weights };
  const solver: AutoPlanSolverOptions = { ...AUTOPLAN_DEFAULTS.solver, ...input.solver };

  // ids: never generated, never reused
  const taken = new Set(input.existing.map((i) => i.id));
  let nextId = 0;
  const takeId = (): Result<string, AutoPlanError> => {
    const id = input.newIds[nextId];
    if (id === undefined) return err("missing-ids");
    nextId += 1;
    if (blank(id)) return err("invalid-id");
    if (taken.has(id)) return err("duplicate-id");
    taken.add(id);
    return ok(id);
  };

  // candidates
  const prepared: Prepared[] = [];
  const seen = new Set<string>();
  for (const c of input.candidates) {
    const p = prepareCandidate(c, input, "probe");
    if (!p.ok) return p;
    if (seen.has(p.value.key)) return err("duplicate-candidate");
    seen.add(p.value.key);
    prepared.push(p.value);
  }
  const rolesOfFood = new Map<string, readonly FoodRole[]>();
  for (const p of prepared) if (p.candidate.kind === "food") rolesOfFood.set(p.candidate.foodId, p.candidate.roles);
  const v = input.variety;
  const limitFor = (foodId: string): number => {
    let limit = v.maxPerDay;
    for (const role of rolesOfFood.get(foodId) ?? []) {
      const l = v.maxPerDayByRole?.[role];
      if (l !== undefined && l < limit) limit = l;
    }
    return limit;
  };

  const prefs = input.preferences ?? {};
  const excludedFoods = new Set(prefs.excludedFoods ?? []);
  const excludedRecipes = new Set(prefs.excludedRecipes ?? []);
  const favourites = new Set([...(prefs.favouriteFoods ?? []).map((id) => `food:${id}`), ...(prefs.favouriteRecipes ?? []).map((id) => `recipe:${id}`)]);
  const allowed = prepared.filter((p) =>
    p.candidate.kind === "food"
      ? !excludedFoods.has(p.candidate.foodId)
      : !excludedRecipes.has(p.candidate.recipeId) && !p.foodIds.some((id) => excludedFoods.has(id)));

  // habits (used as a guide with `targets`, as the plan with `habits`)
  const anyHabit = new Map<string, number>();
  if (input.habits !== undefined) {
    const freq = habitFrequencies(input.habits.log, input.habits.window);
    if (!freq.ok) return err("invalid-window");
    const top = freq.value[0]?.entries ?? 0;
    for (const f of freq.value) anyHabit.set(`${f.kind}:${f.id}`, top > 0 ? f.entries / top : 0);
  }
  const slotHabitCache = new Map<string, ReadonlyMap<string, number>>();
  const slotHabit = (slot: string): Result<ReadonlyMap<string, number>, AutoPlanError> => {
    const cached = slotHabitCache.get(slot);
    if (cached !== undefined) return ok(cached);
    const out = new Map<string, number>();
    if (input.habits !== undefined) {
      const s = habitsForSlot(input.habits.log, slot, input.habits.window, input.habits.log.length + 1);
      if (!s.ok) return err("invalid-window");
      const top = s.value[0]?.entries ?? 0;
      for (const h of s.value) out.set(refKey(h.ref), top > 0 ? h.entries / top : 0);
    }
    slotHabitCache.set(slot, out);
    return ok(out);
  };

  const days = [...new Set(input.days)].sort();
  const eaten = new Set(input.eaten ?? []);
  const plan = new WorkingPlan(input.existing, input.recipes);
  const added: string[] = [];
  const removed: string[] = [];
  const next = generator(input.seed);
  const reports: AutoPlanDayReport[] = [];

  /** May `p` go on `day` given what the day (and `extra`, the picks of the current trial) already uses? */
  const varietyOk = (p: Prepared, day: IsoDate, extra: readonly Prepared[], level: number): boolean => {
    if (level >= 2) return true;
    const extraUses = (key: string): number =>
      extra.filter((e) => e.key === key || e.foodIds.some((id) => `food:${id}` === key)).length;
    if (p.candidate.kind === "recipe" && plan.usesOn(day, p.key) + extraUses(p.key) + 1 > v.maxPerDay) return false;
    for (const id of p.foodIds) if (plan.usesOn(day, `food:${id}`) + extraUses(`food:${id}`) + 1 > limitFor(id)) return false;
    if (level >= 1) return true;
    for (const key of [p.key, ...p.foodIds.map((id) => `food:${id}`)]) {
      let run = 1;
      for (let d = addDays(day, -1); plan.usesOn(d, key) > 0; d = addDays(d, -1)) run += 1;
      for (let d = addDays(day, 1); plan.usesOn(d, key) > 0; d = addDays(d, 1)) run += 1;
      if (run > v.maxConsecutiveDays) return false;
    }
    return true;
  };

  /** The pantry ledger checked and split by food once for the whole run (the movements never change while planning). */
  let pantryLedger: Result<LedgerIndex, AutoPlanError> | undefined;

  /** Share of what is at home for each food on `day`, after what the plan so far takes. */
  const pantryShare = (day: IsoDate): Result<(p: Prepared) => number, AutoPlanError> => {
    const pantry = input.pantry;
    if (pantry === undefined || day < pantry.today) return ok(() => 0);
    const planned = toPlannedConsumption(plan.items, input.recipes, pantry.fulfilled ?? new Map());
    if (!planned.ok) return planned;
    const atHome = new Map<string, boolean>();
    if (pantry.specs.length > 0) {
      if (pantryLedger === undefined) {
        const indexed = indexLedger(pantry.movements);
        pantryLedger = indexed.ok ? indexed : err("pantry-error");
      }
      if (!pantryLedger.ok) return pantryLedger;
      const projections = projectEach(pantry.specs, pantryLedger.value, planned.value, pantry.today, day);
      if (!projections.ok) return err("pantry-error");
      for (const projection of projections.value) atHome.set(projection.foodId, projection.startStock.amount - projection.covered.amount > 0);
    }
    return ok((p) => p.foodIds.filter((id) => atHome.get(id) === true).length / p.foodIds.length);
  };

  for (const day of days) {
    const targets = input.targetsByDay?.get(day) ?? input.targets;
    const goal = dayGoal(targets, solver.nutrientWeights);
    const planned: string[] = [];
    const kept: string[] = [];
    const previous = new Map<string, Set<string>>();
    const unfilled: { slot: string; roles: readonly FoodRole[]; reason: "no-candidate" | "no-habit" }[] = [];
    const relaxed: (Relaxation & Readonly<{ slot: string }>)[] = [];

    // which meals to plan; what `replace` takes away
    for (const s of input.slots) {
      const label = s.slot.trim();
      const inSlot = plan.items.filter((i) => i.day === day && i.slot === label);
      if (inSlot.some((i) => i.locked === true) || (input.mode === "fill" && inSlot.length > 0)) {
        kept.push(label);
        continue;
      }
      planned.push(label);
      previous.set(label, new Set(inSlot.map((i) => refKey(i.ref))));
      for (const i of inSlot) {
        if (eaten.has(i.id)) continue;
        plan.remove(i.id);
        removed.push(i.id);
      }
    }

    let solverReport: AutoPlanDayReport["solver"] = null;
    let fitted: NutrientKey[] = [];
    let notFitted: NutrientKey[] = [];
    let dayVars: Variable[] = [];
    let fixedForReport: Record<NutrientKey, number> = zeroTotals();

    if (input.source === "habits") {
      for (const label of planned) {
        const refs = habitCombination(input, day, label, excludedFoods, excludedRecipes);
        if (!refs.ok) return refs;
        if (refs.value.length === 0) {
          unfilled.push({ slot: label, roles: [], reason: "no-habit" });
          continue;
        }
        for (const ref of refs.value) {
          const id = takeId();
          if (!id.ok) return id;
          const item = createPlanItem({ id: id.value, day, slot: label, ref });
          if (!item.ok) return item;
          plan.add(item.value);
          added.push(id.value);
        }
      }
    } else if (planned.length > 0) {
      // what the day already has, outside what is being planned now
      const fixed = zeroTotals();
      const fixedKnown = new Set<NutrientKey>(NUTRIENT_KEYS);
      for (const item of plan.items) {
        if (item.day !== day) continue;
        const n = planItemNutrients(item, input.foods, input.recipes);
        if (!n.ok) return n;
        for (const key of NUTRIENT_KEYS) {
          const x = n.value[key];
          if (x === null) fixedKnown.delete(key);
          else fixed[key] += x;
        }
      }
      fixedForReport = fixed;
      const shareSum = input.slots.filter((s) => planned.includes(s.slot.trim())).reduce((a, s) => a + s.share, 0);
      const newVars: { item: PlanItem; v: Variable; p: Prepared }[] = [];

      for (const s of input.slots) {
        const label = s.slot.trim();
        if (!planned.includes(label)) continue;
        const habitsHere = slotHabit(label);
        if (!habitsHere.ok) return habitsHere;
        const atHome = pantryShare(day);
        if (!atHome.ok) return atHome;
        const before = previous.get(label) ?? new Set<string>();
        const weightOf = (p: Prepared): number => {
          let w = 1;
          if (favourites.has(p.key)) w *= weights.favourite;
          w *= 1 + weights.habitSlot * (habitsHere.value.get(p.key) ?? 0);
          w *= 1 + weights.habitAny * (anyHabit.get(p.key) ?? 0);
          w *= 1 + weights.pantry * atHome.value(p);
          if (before.has(p.key)) w *= weights.previous;
          return w;
        };
        const usable = allowed.filter((p) => p.candidate.slots === undefined || p.candidate.slots.some((x) => x.trim() === label));
        const keptHere = plan.items.filter((i) => i.day === day && i.slot === label);
        const keptRoles = new Set<FoodRole>();
        for (const i of keptHere) {
          const c = prepared.find((p) => p.key === refKey(i.ref));
          for (const r of c?.candidate.roles ?? []) keptRoles.add(r);
        }
        const terms = slotTerms(goal.terms, fixed, s.share / shareSum);

        let best: Trial | null = null;
        for (let t = 0; t < solver.trials; t += 1) {
          const trial: Trial = { picks: [], vars: [], unfilled: [], relaxed: [], score: Number.POSITIVE_INFINITY };
          const covered = new Set<FoodRole>(keptRoles);
          for (const part of s.parts) {
            if (part.roles.some((r) => covered.has(r))) continue;
            if (part.chance !== undefined && part.chance < 1 && next() >= part.chance) continue;
            const fitting = usable.filter((p) => p.candidate.roles.some((r) => part.roles.includes(r)) && !trial.picks.includes(p));
            // The variety rules give way only when nothing else fits, first the run of days, then the day limit; the report says so.
            let level = 0;
            let pool = fitting.filter((p) => varietyOk(p, day, trial.picks, 0));
            while (pool.length === 0 && level < 2 && fitting.length > 0) {
              level += 1;
              pool = fitting.filter((p) => varietyOk(p, day, trial.picks, level));
            }
            // Data first: a candidate missing a targeted nutrient is used only when nothing complete fits.
            const complete = pool.filter((p) => goal.targeted.every((k) => p.coefficients[k] !== null));
            const choice = pick(complete.length > 0 ? complete : pool, weightOf, next);
            if (choice === null) {
              if (part.chance === undefined || part.chance >= 1) trial.unfilled.push({ roles: part.roles });
              continue;
            }
            trial.picks.push(choice);
            if (level > 0) trial.relaxed.push({ roles: part.roles, rule: level === 1 ? "consecutive-days" : "per-day" });
            for (const r of choice.candidate.roles) covered.add(r);
          }
          if (trial.picks.length === 0) {
            if (best === null) best = trial;
            continue;
          }
          trial.vars = trial.picks.map((p) => {
            const start = clamp((p.lo + p.hi) / 2, p.lo, p.hi);
            return { coefficients: p.coefficients, lo: p.lo, hi: p.hi, step: p.step, start, q: start };
          });
          const keys = goal.targeted.filter((k) => fixedKnown.has(k) && trial.vars.every((x) => x.coefficients[k] !== null));
          const problem: Problem = { terms: terms.filter((x) => keys.includes(x.key)), fixed: zeroTotals(), vars: trial.vars, regularization: solver.regularization };
          solve(problem, solver.iterations, solver.tolerance);
          const continuous = trial.vars.map((x) => x.q);
          roundAndPolish(problem, solver.iterations);
          trial.score = fitError(problem);
          // the day solve starts from (and is pulled towards) the meal's continuous solution
          trial.vars = trial.vars.map((x, i) => ({ ...x, start: continuous[i] ?? x.start, q: continuous[i] ?? x.q }));
          if (best === null || trial.score < best.score) best = trial;
        }
        if (best === null) continue;
        for (const u of best.unfilled) unfilled.push({ slot: label, roles: u.roles, reason: "no-candidate" });
        for (const x of best.relaxed) relaxed.push({ slot: label, ...x });
        for (let i = 0; i < best.picks.length; i += 1) {
          const p = best.picks[i] as Prepared;
          const x = best.vars[i] as Variable;
          const id = takeId();
          if (!id.ok) return id;
          const item = makeItem(id.value, day, label, p, roundTo(x.q, x));
          if (!item.ok) return item;
          plan.add(item.value);
          added.push(id.value);
          newVars.push({ item: item.value, v: x, p });
        }
      }

      // the day-level solve over every new portion of the day
      dayVars = newVars.map((n) => n.v);
      fitted = goal.targeted.filter((k) => fixedKnown.has(k) && dayVars.every((x) => x.coefficients[k] !== null));
      notFitted = goal.targeted.filter((k) => !fitted.includes(k));
      if (dayVars.length > 0) {
        const problem: Problem = { terms: goal.terms.filter((t) => fitted.includes(t.key)), fixed, vars: dayVars, regularization: solver.regularization };
        const outcome = solve(problem, solver.iterations, solver.tolerance);
        roundAndPolish(problem, solver.iterations);
        solverReport = { iterations: outcome.iterations, converged: outcome.converged, error: fitError(problem) };
        for (const n of newVars) {
          const item = makeItem(n.item.id, day, n.item.slot, n.p, n.v.q);
          if (!item.ok) return item;
          plan.replace(item.value);
        }
      }
    }

    const totals = dayTotals(plan.items, day, input.foods, input.recipes);
    if (!totals.ok) return totals;
    const deltas = targetDeltas(totals.value.nutrients, targets, input.targetOptions);
    const unreachable: { nutrient: NutrientKey; reason: UnreachableReason }[] = [];
    for (const key of NUTRIENT_KEYS) {
      const d = deltas[key];
      if (d === undefined || d.status === "ok") continue;
      if (d.status === "unknown" || (input.source === "targets" && notFitted.includes(key))) {
        unreachable.push({ nutrient: key, reason: "missing-data" });
        continue;
      }
      if (input.source === "habits") {
        unreachable.push({ nutrient: key, reason: "from-habits" });
        continue;
      }
      if (dayVars.length === 0) {
        unreachable.push({ nutrient: key, reason: "nothing-planned" });
        continue;
      }
      const t = targets[key] ?? {};
      const atLimit = (side: "lo" | "hi"): number =>
        dayVars.reduce((a, x) => a + (x.coefficients[key] ?? 0) * x[side], fixedForReport[key]);
      const bounds = d.status === "under" ? t.min !== undefined && atLimit("hi") < t.min : t.max !== undefined && atLimit("lo") > t.max;
      unreachable.push({ nutrient: key, reason: bounds ? "bounds" : "trade-off" });
    }
    reports.push({ day, planned, kept, totals: totals.value, deltas, fitted, notFitted, unreachable, unfilled, relaxed, solver: solverReport });
  }

  return ok({ items: plan.items, report: { days: reports, added, removed } });
}

function roundTo(q: number, v: Variable): number {
  return clamp(floor(q / v.step + 0.5) * v.step, v.lo, v.hi);
}

function makeItem(id: string, day: IsoDate, slot: string, p: Prepared, q: number): Result<PlanItem, AutoPlanError> {
  const c = p.candidate;
  if (c.kind === "recipe") return createPlanItem({ id, day, slot, ref: { kind: "recipe", recipeId: c.recipeId, servings: q } });
  const quantity = createQuantity(q, c.unit);
  if (!quantity.ok) return err("invalid-quantity");
  return createPlanItem({ id, day, slot, ref: { kind: "food", foodId: c.foodId, quantity: quantity.value } });
}

/** Weighted choice: a candidate is drawn with probability proportional to its weight; zero weights never are. */
function pick(pool: readonly Prepared[], weightOf: (p: Prepared) => number, next: () => number): Prepared | null {
  const weights = pool.map(weightOf);
  const total = weights.reduce((a, w) => a + w, 0);
  if (!(total > 0)) return null;
  let r = next() * total;
  for (let i = 0; i < pool.length; i += 1) {
    const w = weights[i] ?? 0;
    if (w > 0 && r < w) return pool[i] ?? null;
    r -= w;
  }
  for (let i = pool.length - 1; i >= 0; i -= 1) if ((weights[i] ?? 0) > 0) return pool[i] ?? null;
  return null;
}

/**
 * «From my habits», as in the old Engine: the meal gets what the athlete had in it on the latest same weekday in the
 * window, else the commonest combination; portions are the usual ones (`habitsForSlot`). No calculation.
 */
function habitCombination(
  input: AutoPlanInput,
  day: IsoDate,
  slot: string,
  excludedFoods: ReadonlySet<string>,
  excludedRecipes: ReadonlySet<string>,
): Result<readonly PlanRef[], AutoPlanError> {
  const habits = input.habits;
  if (habits === undefined) return err("habits-required");
  const usual = habitsForSlot(habits.log, slot, habits.window, habits.log.length + 1);
  if (!usual.ok) return err("invalid-window");
  const wanted = slot.trim().toLowerCase();
  const byDay = new Map<IsoDate, Set<string>>();
  for (const e of habits.log) {
    if (e.ref === undefined || e.day < habits.window.from || e.day > habits.window.to || e.slot.trim().toLowerCase() !== wanted) continue;
    const set = byDay.get(e.day) ?? new Set<string>();
    set.add(refKey(e.ref));
    byDay.set(e.day, set);
  }
  const sameWeekday = [...byDay.keys()].filter((d) => (((toDayNumber(day) - toDayNumber(d)) % 7) + 7) % 7 === 0).sort();
  let combination: readonly string[] = [];
  const latest = sameWeekday[sameWeekday.length - 1];
  if (latest !== undefined) combination = [...(byDay.get(latest) ?? [])].sort();
  else {
    const counts = new Map<string, { n: number; last: IsoDate; keys: string[] }>();
    for (const [d, set] of byDay) {
      const keys = [...set].sort();
      const id = keys.join("|");
      const c = counts.get(id);
      if (c === undefined) counts.set(id, { n: 1, last: d, keys });
      else {
        c.n += 1;
        if (d > c.last) c.last = d;
      }
    }
    const top = [...counts.entries()].sort(([ka, a], [kb, b]) => b.n - a.n || (a.last < b.last ? 1 : a.last > b.last ? -1 : 0) || (ka < kb ? -1 : 1))[0];
    combination = top?.[1].keys ?? [];
  }
  const refs: PlanRef[] = [];
  for (const key of combination) {
    const ref = usual.value.find((h) => refKey(h.ref) === key)?.ref;
    if (ref === undefined) continue;
    if (ref.kind === "food" && (excludedFoods.has(ref.foodId) || !input.foods.has(ref.foodId))) continue;
    if (ref.kind === "recipe") {
      const recipe = input.recipes.get(ref.recipeId);
      if (recipe === undefined || excludedRecipes.has(ref.recipeId) || recipe.ingredients.some((i) => excludedFoods.has(i.foodId))) continue;
    }
    refs.push(ref);
  }
  return ok(refs);
}
