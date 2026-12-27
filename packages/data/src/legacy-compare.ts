import { dayTotals, logDayTotals, mondayOf, type Food, type IsoDate, type MealLogEntry, type PlanItem, type Recipe } from "@sinew/domain";
import { activityFromData } from "./activity-records";
import { foodFromData, planItemFromData, recipeFromData } from "./domain-records";
import type { LegacyImportPlan } from "./legacy-import";
import { dayOf, entriesOf, field, isObj, listOf, numberOf, readLegacyState, sub } from "./legacy-read";
import { weighInFromData, mealLogFromData } from "./training-records";

/**
 * Engine → Sinew, the derived numbers read twice and by independent roads: the energy and macros of each day and week, the
 * mean weight of each week, the distance of the sessions and the steps. «Engine» is the old formula applied to the old rows
 * (food per 100 × quantity / 100; a recipe per portion from the eaten snapshot when there is one; a quick add as typed; an
 * unknown nutrient counted as 0, as the old sums did). «Sinew» is the domain (`dayTotals`, `logDayTotals`, the weigh-in and
 * activity records) on what the plan creates. A difference is never hidden and never forced to zero: each one is given a cause.
 *
 *  - `quarantined-entries`: a row of that day/week/month waits in the quarantine (it was not imported), so Sinew has less;
 *  - `recipe-snapshot`: the old Engine summed an eaten recipe from the snapshot taken when it was eaten; Sinew uses the recipe
 *    as it is now (decision: the log follows the current recipe; the snapshot is kept in the quarantine). Not an error;
 *  - `unexplained`: a difference nothing above accounts for. It must be zero; a test and the in-app report treat it as a bug.
 */

export type DifferenceCause = "quarantined-entries" | "recipe-snapshot" | "unexplained";

export interface Macros {
  readonly kcal: number;
  readonly protein: number;
  readonly carbs: number;
  readonly fat: number;
}

export interface MacroComparison {
  /** `YYYY-MM-DD` of the day, or of the Monday of the week. */
  readonly day: IsoDate;
  readonly engine: Macros;
  readonly sinew: Macros;
  /** `null` when the two agree (within 0.5 kcal and 0.05 g). */
  readonly cause: DifferenceCause | null;
}

export interface ValueComparison {
  readonly label: string;
  readonly engine: number;
  readonly sinew: number;
  readonly cause: DifferenceCause | null;
}

export interface EngineComparison {
  readonly plannedDays: readonly MacroComparison[];
  readonly plannedWeeks: readonly MacroComparison[];
  readonly eatenDays: readonly MacroComparison[];
  readonly eatenWeeks: readonly MacroComparison[];
  /** Mean weight of each week (Monday), Engine's series against the weigh-ins imported. */
  readonly weightWeeks: readonly ValueComparison[];
  /** Distance of the done sessions (km) per month and in total. */
  readonly distance: readonly ValueComparison[];
  readonly steps: ValueComparison;
  /** Differences by cause, over all the comparisons above. */
  readonly differences: Readonly<Record<DifferenceCause, number>>;
}

const ZERO: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
const add = (a: Macros, b: Macros): Macros => ({ kcal: a.kcal + b.kcal, protein: a.protein + b.protein, carbs: a.carbs + b.carbs, fat: a.fat + b.fat });
const scale = (a: Macros, k: number): Macros => ({ kcal: a.kcal * k, protein: a.protein * k, carbs: a.carbs * k, fat: a.fat * k });
const round = (n: number): number => Math.round(n * 100) / 100;
const rounded = (m: Macros): Macros => ({ kcal: round(m.kcal), protein: round(m.protein), carbs: round(m.carbs), fat: round(m.fat) });
const same = (a: Macros, b: Macros): boolean => Math.abs(a.kcal - b.kcal) < 0.5 && Math.abs(a.protein - b.protein) < 0.05 && Math.abs(a.carbs - b.carbs) < 0.05 && Math.abs(a.fat - b.fat) < 0.05;
const DATE = /\d{4}-\d{2}-\d{2}/;

/** The Engine way: a food's per-100 values, unknown as 0. */
function per100(food: unknown): Macros {
  const per = sub(food, "per");
  const n = (k: string): number => numberOf(sub(per, k)) ?? 0;
  return { kcal: n("kcal"), protein: n("p"), carbs: n("c"), fat: n("f") };
}

export function compareEngineToSinew(rawBackup: unknown, plan: LegacyImportPlan, options: { readonly referenceFoods?: unknown } = {}): EngineComparison | null {
  const state = readLegacyState(rawBackup);
  if (!state.ok) return null;
  const parts = state.value.parts;
  const oldFoods = new Map<string, unknown>([...entriesOf(options.referenceFoods), ...entriesOf(parts.get("foods"))]);
  const oldRecipes = new Map<string, unknown>(entriesOf(parts.get("recipes")));

  const recipePerPortion = (servings: unknown, ingredients: unknown): Macros | null => {
    const sv = numberOf(servings) ?? 1;
    if (!(sv > 0)) return null;
    const total = listOf(ingredients).reduce<Macros>((a, i) => (isObj(i) ? add(a, scale(per100(oldFoods.get(String(field(i, "food")))), (numberOf(field(i, "g")) ?? 0) / 100)) : a), ZERO);
    return scale(total, 1 / sv);
  };
  const engineItem = (item: unknown): Macros => {
    if (!isObj(item)) return ZERO;
    const qty = numberOf(field(item, "qty")) ?? 0;
    const kind = field(item, "kind");
    if (kind === "quick") {
      const m = field(item, "m");
      const n = (k: string): number => (isObj(m) ? numberOf(field(m, k)) ?? 0 : 0);
      return { kcal: n("kcal"), protein: n("p"), carbs: n("c"), fat: n("f") };
    }
    if (kind === "recipe") {
      const snap = field(item, "snap");
      const r = oldRecipes.get(String(field(item, "ref")));
      const per = isObj(snap) ? recipePerPortion(field(snap, "sv"), field(snap, "ing")) : isObj(r) ? recipePerPortion(field(r, "servings"), field(r, "ingredients")) : null;
      return per === null ? ZERO : scale(per, qty);
    }
    return scale(per100(oldFoods.get(String(field(item, "ref")))), qty / 100);
  };

  // What Sinew holds, read back through the bridges and the domain.
  const foods = new Map<string, Food>();
  const recipes = new Map<string, Recipe>();
  const items: PlanItem[] = [];
  const log: MealLogEntry[] = [];
  const weighIns: { day: IsoDate; kg: number }[] = [];
  const activityMeters: { day: IsoDate; m: number }[] = [];
  for (const r of plan.records) {
    if (r.collection === "foods") {
      const x = foodFromData(r.data);
      if (x.ok) foods.set(x.value.id, x.value);
    } else if (r.collection === "recipes") {
      const x = recipeFromData(r.data);
      if (x.ok) recipes.set(x.value.id, x.value);
    } else if (r.collection === "plan_items") {
      const x = planItemFromData(r.data);
      if (x.ok) items.push(x.value);
    } else if (r.collection === "meal_log") {
      const x = mealLogFromData(r.data);
      if (x.ok) log.push(x.value);
    } else if (r.collection === "weigh_ins") {
      const x = weighInFromData(r.data);
      if (x.ok) weighIns.push({ day: x.value.day, kg: x.value.weightKg });
    } else if (r.collection === "activities") {
      const x = activityFromData(r.data);
      if (x.ok) activityMeters.push({ day: x.value.day, m: x.value.distanceMeters ?? 0 });
    }
  }
  const sinewMacros = (totals: { ok: true; value: { nutrients: Record<"kcal" | "protein" | "carbs" | "fat", { total: number }> } } | { ok: false }): Macros =>
    totals.ok ? { kcal: totals.value.nutrients.kcal.total, protein: totals.value.nutrients.protein.total, carbs: totals.value.nutrients.carbs.total, fat: totals.value.nutrients.fat.total } : ZERO;

  // Why a day may differ: quarantined rows of that day, and eaten-recipe snapshots (the only formula that differs by design).
  const quarantineByDay = new Map<string, { snapshot: number; other: number }>();
  for (const q of plan.quarantine) {
    const m = /^days\/(\d{4}-\d{2}-\d{2})(\/|#|$)/.exec(q.path);
    if (m === null) continue;
    const slot = quarantineByDay.get(m[1] as string) ?? { snapshot: 0, other: 0 };
    if (q.path.endsWith("#snap")) slot.snapshot += 1;
    else if (!q.path.endsWith("#settings")) slot.other += 1;
    quarantineByDay.set(m[1] as string, slot);
  }
  const causeOfDay = (day: string): DifferenceCause => {
    const q = quarantineByDay.get(day);
    if (q !== undefined && q.other > 0) return "quarantined-entries";
    if (q !== undefined && q.snapshot > 0) return "recipe-snapshot";
    return "unexplained";
  };

  const engineDays = new Map<IsoDate, { planned: Macros; eaten: Macros }>();
  for (const [date, day] of entriesOf(parts.get("days"))) {
    const iso = dayOf(date);
    if (iso === null || !isObj(day)) continue;
    let planned = ZERO;
    let eaten = ZERO;
    for (const [, list] of entriesOf(field(day, "meals"))) {
      for (const item of listOf(list)) {
        const m = engineItem(item);
        planned = add(planned, m);
        if (isObj(item) && field(item, "eaten") === true) eaten = add(eaten, m);
      }
    }
    engineDays.set(iso, { planned, eaten });
  }

  const compare = (scope: "planned" | "eaten"): { days: MacroComparison[]; weeks: MacroComparison[] } => {
    const days: MacroComparison[] = [];
    const weekEngine = new Map<IsoDate, Macros>();
    const weekSinew = new Map<IsoDate, Macros>();
    const weekCause = new Map<IsoDate, DifferenceCause>();
    for (const day of [...engineDays.keys()].sort()) {
      const engine = (engineDays.get(day) as { planned: Macros; eaten: Macros })[scope];
      const sinew = sinewMacros(scope === "planned" ? dayTotals(items, day, foods, recipes) : logDayTotals(log, day, foods, recipes));
      const differs = !same(engine, sinew);
      const cause = differs ? causeOfDay(day) : null;
      days.push({ day, engine: rounded(engine), sinew: rounded(sinew), cause });
      const monday = mondayOf(day);
      weekEngine.set(monday, add(weekEngine.get(monday) ?? ZERO, engine));
      weekSinew.set(monday, add(weekSinew.get(monday) ?? ZERO, sinew));
      if (cause !== null && (weekCause.get(monday) === undefined || cause === "unexplained")) weekCause.set(monday, cause);
    }
    const weeks = [...weekEngine.keys()].sort().map((monday): MacroComparison => {
      const engine = weekEngine.get(monday) as Macros;
      const sinew = weekSinew.get(monday) as Macros;
      return { day: monday, engine: rounded(engine), sinew: rounded(sinew), cause: same(engine, sinew) ? null : weekCause.get(monday) ?? "unexplained" };
    });
    return { days, weeks };
  };
  const planned = compare("planned");
  const eaten = compare("eaten");

  // Weight: the old series (`body.w`, then the log's weights that are not estimates), mean per Monday week.
  const series = new Map<IsoDate, number>();
  for (const [d, v] of entriesOf(sub(parts.get("body"), "w"))) {
    const kg = numberOf(v);
    const iso = dayOf(d);
    if (iso !== null && kg !== null && kg > 0) series.set(iso, kg);
  }
  for (const [, doc] of entriesOf(parts.get("logm"))) {
    for (const [d, day] of entriesOf(sub(doc, "days"))) {
      const iso = dayOf(d);
      const kg = isObj(day) ? numberOf(field(day, "weight")) : null;
      if (iso !== null && isObj(day) && kg !== null && kg > 0 && field(day, "estW") !== true) series.set(iso, kg);
    }
  }
  const meanByWeek = (rows: readonly { day: IsoDate; kg: number }[]): Map<IsoDate, number> => {
    const acc = new Map<IsoDate, { sum: number; n: number }>();
    for (const r of rows) {
      const k = mondayOf(r.day);
      const a = acc.get(k) ?? { sum: 0, n: 0 };
      acc.set(k, { sum: a.sum + r.kg, n: a.n + 1 });
    }
    return new Map([...acc].map(([k, a]) => [k, a.sum / a.n]));
  };
  const engineWeeks = meanByWeek([...series].map(([day, kg]) => ({ day, kg })));
  const sinewWeeks = meanByWeek(weighIns);
  const weightQuarantine = plan.quarantine.filter((q) => /weight/i.test(q.reason)).flatMap((q) => (DATE.exec(q.path)?.[0] !== undefined ? [mondayOf(DATE.exec(q.path)?.[0] as IsoDate)] : []));
  const explained = new Set<string>(weightQuarantine);
  const weightWeeks: ValueComparison[] = [...engineWeeks.keys()].sort().map((monday) => {
    const engine = engineWeeks.get(monday) as number;
    const sinew = sinewWeeks.get(monday) ?? 0;
    const agree = Math.abs(engine - sinew) < 0.005;
    return { label: monday, engine: round(engine), sinew: round(sinew), cause: agree ? null : explained.has(monday) ? "quarantined-entries" : "unexplained" };
  });

  // Distance of the sessions (km) per month, as the old totals read `km` of each workout (Rest and sessions without minutes excluded as the importer does).
  const engineKm = new Map<string, number>();
  for (const [, doc] of entriesOf(parts.get("logm"))) {
    for (const [d, day] of entriesOf(sub(doc, "days"))) {
      if (dayOf(d) === null) continue;
      for (const w of listOf(isObj(day) ? field(day, "workouts") : undefined)) {
        const km = isObj(w) && field(w, "sport") !== "Rest" ? numberOf(field(w, "km")) : null;
        if (km !== null && km > 0) engineKm.set(d.slice(0, 7), (engineKm.get(d.slice(0, 7)) ?? 0) + km);
      }
    }
  }
  const sinewKm = new Map<string, number>();
  for (const a of activityMeters) sinewKm.set(a.day.slice(0, 7), (sinewKm.get(a.day.slice(0, 7)) ?? 0) + a.m / 1000);
  const sessionQuarantine = new Set(plan.quarantine.filter((q) => /\/workouts\//.test(q.path)).map((q) => DATE.exec(q.path)?.[0]?.slice(0, 7) ?? ""));
  const months = [...new Set([...engineKm.keys(), ...sinewKm.keys()])].sort();
  const distance: ValueComparison[] = months.map((m) => {
    const engine = engineKm.get(m) ?? 0;
    const sinew = sinewKm.get(m) ?? 0;
    return { label: m, engine: round(engine), sinew: round(sinew), cause: Math.abs(engine - sinew) < 0.005 ? null : sessionQuarantine.has(m) ? "quarantined-entries" : "unexplained" };
  });
  const sum = (m: ReadonlyMap<string, number>): number => [...m.values()].reduce((a, x) => a + x, 0);
  distance.push({ label: "total", engine: round(sum(engineKm)), sinew: round(sum(sinewKm)), cause: Math.abs(sum(engineKm) - sum(sinewKm)) < 0.005 ? null : sessionQuarantine.size > 0 ? "quarantined-entries" : "unexplained" });

  // Steps: the daily totals of the old log against the `daily_steps` records the plan creates. A day left in quarantine (a count that is not a whole number) explains a difference.
  let engineSteps = 0;
  for (const [, doc] of entriesOf(parts.get("logm"))) {
    for (const [d, day] of entriesOf(sub(doc, "days"))) {
      const steps = dayOf(d) !== null && isObj(day) ? numberOf(field(day, "steps")) : null;
      if (steps !== null && steps > 0) engineSteps += steps;
    }
  }
  const sinewSteps = plan.records.filter((r) => r.collection === "daily_steps").reduce((a, r) => a + (numberOf(sub(r.data, "steps")) ?? 0), 0);
  const stepsInQuarantine = plan.quarantine.some((q) => q.path.endsWith("#steps"));
  const steps: ValueComparison = { label: "steps", engine: engineSteps, sinew: sinewSteps, cause: engineSteps === sinewSteps ? null : stepsInQuarantine ? "quarantined-entries" : "unexplained" };

  const all: (DifferenceCause | null)[] = [...planned.days, ...planned.weeks, ...eaten.days, ...eaten.weeks, ...weightWeeks, ...distance, steps].map((c) => c.cause);
  const differences = { "quarantined-entries": 0, "recipe-snapshot": 0, unexplained: 0 } satisfies Record<DifferenceCause, number>;
  for (const c of all) if (c !== null) differences[c] += 1;
  return { plannedDays: planned.days, plannedWeeks: planned.weeks, eatenDays: eaten.days, eatenWeeks: eaten.weeks, weightWeeks, distance, steps, differences };
}
