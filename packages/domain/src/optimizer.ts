import { fillTowardLimits, type FillLimitsError, type FillLimitsInput, type FillLimitsResult } from "./fillplan";
import { compareMoney, sumCosts, type Cost, type Currency, type Money, type Price } from "./money";
import { planItemCost, type PlanItem } from "./mealplan";
import { err, ok, type Result } from "./result";

/**
 * The meal optimiser: several ways to fill the empty meals towards the limits, compared by how close they get and by what they cost. Each
 * way is a `fillTowardLimits`, so no maximum is ever passed and the plan itself is never touched. It is a SEARCH among a stated number of
 * attempts, not a proof: «the best of N tried», never «the best possible». Pure: the same input gives the same answer.
 */

export const OPTIMIZE_PRIORITIES = ["limits", "cost"] as const;
/** `limits`: the closest to the limits, cheaper first among equals. `cost`: the cheapest among those about as close as the closest. */
export type OptimizePriority = (typeof OPTIMIZE_PRIORITIES)[number];

/** Attempts that only change the order the foods are tried in. */
export const OPTIMIZE_SEEDS = 8;
/** Attempts that leave out, one after the other, the food that weighs most on the cost. */
export const OPTIMIZE_CHEAPER_ROUNDS = 6;
/** How much farther from the limits (mean relative shortfall, see `distance`) than the closest a proposal may be; farther ones are dropped. An engineering choice, stated on screen. */
export const OPTIMIZE_SLACK = 0.05;

export type OptimizeInput = Readonly<{
  /** Without `seed`: the optimiser goes through its own. */
  fill: Omit<FillLimitsInput, "seed">;
  prices: ReadonlyMap<string, Price>;
  currency: Currency;
  priority: OptimizePriority;
  /** The most the new meals should cost; among those close enough, one over it comes after every one within it. */
  budget?: Money;
}>;

export type OptimizedFill = Readonly<{
  entries: readonly PlanItem[];
  fill: FillLimitsResult;
  /** Mean over the days asked of the relative shortfall of each nutrient still short (0 = every goal reached within the tolerance of the filling). */
  distance: number;
  /** Cost of the new entries; `null` when none has a price. */
  cost: Cost | null;
  /** Foods used that have no price: the cost leaves them out, so it is a lower bound. */
  missingPrice: readonly string[];
  /** `null` without a budget or when the cost is not fully known and is still within it. */
  withinBudget: boolean | null;
}>;

export type OptimizeResult = Readonly<{
  /** The distinct proposals about as close to the limits as the closest, best first. Empty when nothing can be added. */
  proposals: readonly OptimizedFill[];
  tried: number;
}>;

export type OptimizeError = FillLimitsError;

const signature = (entries: readonly PlanItem[]): string =>
  entries
    .map((e) => `${e.day}|${e.slot}|${e.ref.kind === "food" ? `${e.ref.foodId}:${String(e.ref.quantity.amount)}${e.ref.quantity.unit}` : e.ref.kind === "recipe" ? `${e.ref.recipeId}:${String(e.ref.servings)}` : "free"}`)
    .sort()
    .join(";");

function distanceOf(fill: FillLimitsResult): number {
  if (fill.days.length === 0) return 0;
  let sum = 0;
  for (const day of fill.days) for (const short of day.short) if (short.goal > 0) sum += (short.goal - short.total) / short.goal;
  return sum / fill.days.length;
}

function judge(fill: FillLimitsResult, input: OptimizeInput): Result<OptimizedFill, OptimizeError> {
  const costs: Cost[] = [];
  const missing = new Set<string>();
  for (const entry of fill.entries) {
    const cost = planItemCost(entry, input.fill.foods, input.fill.recipes, input.prices);
    if (!cost.ok) return err(cost.error);
    if (cost.value.cost !== null) costs.push(cost.value.cost);
    for (const id of cost.value.missingPrice) missing.add(id);
  }
  const total = costs.length === 0 ? null : sumCosts(costs, input.currency);
  if (total !== null && !total.ok) return err(total.error === "currency-mismatch" ? "currency-mismatch" : "out-of-range");
  const cost = total === null ? null : total.value;
  let withinBudget: boolean | null = null;
  if (input.budget !== undefined && cost !== null) {
    const compared = compareMoney(cost.money, input.budget);
    if (!compared.ok) return err("currency-mismatch");
    // Known parts alone over the budget: over it for sure. Within it with a price missing: not known.
    withinBudget = compared.value > 0 ? false : missing.size > 0 ? null : true;
  }
  return ok(Object.freeze({ entries: fill.entries, fill, distance: distanceOf(fill), cost, missingPrice: Object.freeze([...missing].sort()), withinBudget }));
}

/** The food that costs most in a proposal (over all its entries, recipes by their ingredients), or `null` when none has a price. */
function dearestFood(p: OptimizedFill, input: OptimizeInput): string | null {
  const spent = new Map<string, number>();
  for (const entry of p.entries) {
    for (const [foodId] of input.prices) {
      const only = planItemCost(entry, input.fill.foods, input.fill.recipes, new Map([[foodId, input.prices.get(foodId) as Price]]));
      if (only.ok && only.value.cost !== null) spent.set(foodId, (spent.get(foodId) ?? 0) + only.value.cost.money.minor);
    }
  }
  let best: string | null = null;
  for (const [foodId, minor] of spent) if (best === null || minor > (spent.get(best) as number) || (minor === spent.get(best) && foodId < best)) best = foodId;
  return best;
}

/** Known cost first and lower first; more foods without a price come later, an unknown cost last. */
function byCost(a: OptimizedFill, b: OptimizedFill): number {
  if (a.missingPrice.length !== b.missingPrice.length) return a.missingPrice.length - b.missingPrice.length;
  if (a.cost === null || b.cost === null) return a.cost === b.cost ? 0 : a.cost === null ? 1 : -1;
  return a.cost.money.minor - b.cost.money.minor;
}

export function optimizeFill(input: OptimizeInput): Result<OptimizeResult, OptimizeError> {
  const found = new Map<string, OptimizedFill>();
  let tried = 0;
  const attempt = (seed: number, without: readonly string[]): Result<OptimizedFill, OptimizeError> => {
    tried += 1;
    const filled = fillTowardLimits({ ...input.fill, seed, excludedFoods: [...(input.fill.excludedFoods ?? []), ...without] });
    if (!filled.ok) return filled;
    const judged = judge(filled.value, input);
    if (judged.ok && judged.value.entries.length > 0) {
      const key = signature(judged.value.entries);
      if (!found.has(key)) found.set(key, judged.value);
    }
    return judged;
  };

  for (let seed = 1; seed <= OPTIMIZE_SEEDS; seed += 1) {
    const made = attempt(seed, []);
    if (!made.ok) return made;
  }
  if (found.size === 0) return ok(Object.freeze({ proposals: Object.freeze([]), tried }));

  const rank = (): OptimizedFill[] => {
    const every = [...found.values()];
    const closest = every.reduce((least, p) => (p.distance < least ? p.distance : least), Number.POSITIVE_INFINITY);
    // Far from the limits but cheap is not a day of food (oil alone costs little): it is not proposed at all.
    const all = every.filter((p) => p.distance <= closest + OPTIMIZE_SLACK);
    const over = (p: OptimizedFill): number => (p.withinBudget === false ? 1 : 0);
    return all.sort((a, b) =>
      over(a) - over(b) ||
      (input.priority === "cost" ? byCost(a, b) || a.distance - b.distance : a.distance - b.distance || byCost(a, b)) ||
      (signature(a.entries) < signature(b.entries) ? -1 : 1));
  };

  // Cheaper: from the best so far, leave out what costs most, and again from what comes out, while there is something to leave out.
  if (input.prices.size > 0 && (input.priority === "cost" || input.budget !== undefined)) {
    const without: string[] = [];
    let from = rank()[0];
    for (let round = 0; round < OPTIMIZE_CHEAPER_ROUNDS && from !== undefined; round += 1) {
      const dearest = dearestFood(from, input);
      if (dearest === null) break;
      without.push(dearest);
      const made = attempt(1 + round, without);
      if (!made.ok) return made;
      if (made.value.entries.length === 0) break;
      from = made.value;
    }
  }
  return ok(Object.freeze({ proposals: Object.freeze(rank()), tried }));
}
