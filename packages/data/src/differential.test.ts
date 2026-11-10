/**
 * SNW-285 — differential tests Engine -> Sinew (data half): the two places where the old numbers cross a boundary.
 *  1. Open Food Facts: the same wire payload goes through the old `offToFood` and through Sinew `parseOffProduct` +
 *     `importOffProduct`.
 *  2. The importer (R12): the legacy state of the synthetic fixture goes through `planLegacyImport`, and the records it
 *     writes are read back through the bridges and fed to the domain; plan totals, shopping list and pantry must give the
 *     numbers the old Engine printed on that same state.
 *
 * The LEGACY literals were printed by running the old Engine (read only, commit 3c5ffde, Chromium, network blocked) on
 * its own synthetic fixture on 28/10/2026; see packages/domain/src/differential.test.ts for the method. Differences are
 * named D-xx and explained in docs/DIFFERENTIAL.md.
 */
import {
  addDays,
  buildShoppingList,
  costOf,
  createQuantity,
  dayTotals,
  fulfilledByLog,
  importOffProduct,
  isIsoDate,
  shoppingNeeds,
  stockSpecOf,
  toPlannedConsumption,
  type Food,
  type IsoDate,
  type MealLogEntry,
  type PlanItem,
  type Recipe,
  type Result,
  type StockMovement,
} from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { foodFromData, movementFromData, planItemFromData, recipeFromData } from "./domain-records";
import { foodPriceFromData } from "./price-records";
import { planLegacyImport, type LegacyImportPlan } from "./legacy-import";
import { parseOffProduct } from "./off-records";
import { mealLogFromData } from "./training-records";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
function failure<T, E>(r: Result<T, E>): E {
  if (r.ok) throw new Error("expected an error");
  return r.error;
}
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};

// ---------------------------------------------------------------------------------------------- 1. Open Food Facts

describe("Open Food Facts: the same product through the old offToFood and through parseOffProduct + importOffProduct", () => {
  const CODE = "4006381333931";
  const BASE = { "energy-kcal_100g": 100, proteins_100g: 5, carbohydrates_100g: 10, fat_100g: 2 };
  const imported = (nutriments: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
    const parsed = value(parseOffProduct({ status: 1, code: CODE, product: { code: CODE, product_name: "P", nutriments, ...extra } }));
    return importOffProduct(parsed, "food-1");
  };
  const per100 = (nutriments: Record<string, unknown>, extra: Record<string, unknown> = {}): Food["per100"] => value(imported(nutriments, extra)).food.per100;

  it("S-32 equal: salt from sodium x 2.5 when the product gives only sodium; the stated salt wins; fibre 0 is a given 0", () => {
    // Engine, executed (offToFood): sodium_100g 0.4 + fiber_100g 0 -> salt 1, fib 0, sug/sat null; salt 1.2 with sodium 9 -> 1.2; salt_100g 0 -> 0
    const a = value(imported({ ...BASE, sodium_100g: 0.4, fiber_100g: 0 }));
    expect(a.food.per100.salt).toBe(1);
    expect(a.food.per100.fibre).toBe(0);
    expect([a.food.per100.sugars, a.food.per100.saturated]).toEqual([null, null]);
    expect(a.derived).toEqual(["salt-from-sodium"]);
    expect(per100({ ...BASE, salt_100g: 1.2, sodium_100g: 9 }).salt).toBe(1.2);
    expect(per100({ ...BASE, salt_100g: 0 }).salt).toBe(0);
    expect(0.4 * 2.5).toBe(1);
  });

  it("S-33 equal: a nutrient the product does not state is unknown, the four mandatory values are untouched", () => {
    // Engine, executed: no optional nutrient -> fib, sug, sat, salt all null; kcal/p/c/f 100/5/10/2
    const p = per100(BASE);
    expect([p.fibre, p.sugars, p.saturated, p.salt]).toEqual([null, null, null, null]);
    expect([p.kcal, p.protein, p.carbs, p.fat]).toEqual([100, 5, 10, 2]);
  });

  it("S-34 equal: the pack, the unit and the first brand", () => {
    // Engine, executed: product_quantity 330, product_quantity_unit ml, brands "Acme, Other" -> unit ml, pack 330 (brand: first one)
    const f = value(imported(BASE, { product_quantity: 330, product_quantity_unit: "ml", brands: "Acme, Other" }));
    expect(f.food.basis).toBe("ml");
    expect(f.food.packSize).toMatchObject({ amount: 330, unit: "ml" });
    expect(f.food.brand).toBe("Acme");
  });

  it("D-15 documented difference: salt from sodium keeps its precision (legacy rounds to 1 decimal)", () => {
    // Engine, executed: sodium_100g 0.504 -> salt 1.3 (1.26 rounded by optN); Sinew 1.26
    expect(per100({ ...BASE, sodium_100g: 0.504 }).salt).toBe(1.26);
    expect(0.504 * 2.5).toBeCloseTo(1.26, 12);
  });

  it("D-16 documented difference: energy from kJ keeps one decimal (legacy rounds to whole kcal)", () => {
    // Engine, executed: energy_100g 1500 (kJ) -> kcal 359 (r0 of 358.5); Sinew 358.5
    const imp = value(imported({ energy_100g: 1500, proteins_100g: 5, carbohydrates_100g: 10, fat_100g: 2 }));
    expect(imp.food.per100.kcal).toBe(358.5);
    expect(imp.derived).toEqual(["kcal-from-kj"]);
    expect(1500 / 4.184).toBeCloseTo(358.5, 1);
  });

  it("D-17 documented difference: missing energy is unknown, not 4P + 4C + 9F (legacy filled 165 from the macros)", () => {
    // Engine, executed: no energy-kcal_100g and no kJ, P 10 / C 20 / F 5 -> kcal 165 (4*10 + 4*20 + 9*5)
    const imp = value(imported({ proteins_100g: 10, carbohydrates_100g: 20, fat_100g: 5, fiber_100g: 3 }));
    expect(imp.food.per100.kcal).toBeNull();
    expect(imp.food.confirmed).toBe(false);
    expect(4 * 10 + 4 * 20 + 9 * 5).toBe(165);
  });

  it("D-18 documented difference: a product with a name and no values keeps every value unknown and unconfirmed (legacy: 0 kcal, flagged 'incomplete')", () => {
    // Engine, executed: nutriments {} -> per { kcal 0, p 0, c 0, f 0 }, incomplete: true
    const imp = value(imported({}));
    expect(Object.values(imp.food.per100)).toEqual([null, null, null, null, null, null, null, null]);
    expect(imp.food.confirmed).toBe(false);
  });

  it("D-19 documented difference: a negative or impossible value is discarded and said so (legacy: negative salt became a known 0; kcal 1000 accepted)", () => {
    // Engine, executed: salt_100g -3 -> salt 0; kcal 1000 with P 5 / C 10 / F 2 -> accepted as 1000 kcal per 100 g
    const neg = value(imported({ ...BASE, salt_100g: -3 }));
    expect(neg.food.per100.salt).toBeNull();
    expect(neg.discarded).toEqual(["salt"]);
    expect(failure(imported({ "energy-kcal_100g": 1000, proteins_100g: 5, carbohydrates_100g: 10, fat_100g: 2 }))).toBe("invalid-nutrient");
  });

  it("D-21 documented difference: a barcode with a wrong check digit is refused (legacy kept any digits as the food id)", () => {
    // Engine, executed: offToFood("8000000000011", ...) -> a food with id "off-8000000000011" and that barcode, although 8000000000011 is not a valid EAN-13
    const parsed = value(parseOffProduct({ status: 1, code: "8000000000011", product: { code: "8000000000011", product_name: "P", nutriments: BASE } }));
    expect(failure(importOffProduct(parsed, "food-1"))).toBe("invalid-barcode");
  });

  it("D-20 documented difference: a comma decimal from the wire is read (legacy lost it: '12,5' -> unknown)", () => {
    // Engine, executed: sugars_100g "12,5" -> sug null, fiber_100g "abc" -> fib null
    const p = per100({ ...BASE, sugars_100g: "12,5", fiber_100g: "abc" });
    expect(p.sugars).toBe(12.5);
    expect(p.fibre).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------- 2. the importer as a bridge

/** The legacy state of `tests/fixtures/synthetic.js` (rice, chicken, oil, one recipe, seven days), as the old backup file stores it. */
function legacyState(options: { chickenInBowl: number; ricePantry: number; eatenToday: boolean }): Record<string, unknown> {
  const per = (kcal: number, p: number, c: number, f: number) => ({ kcal, p, c, f, fib: 0 });
  const foodOf = (id: string, name: string, p: ReturnType<typeof per>, pack: number, role: string) => ({ id, name, brand: "", unit: "g", per: p, servings: [], pack, cat: "pantry", role, meals: ["m", "d"], source: "custom" });
  const days: Record<string, unknown> = {};
  for (let i = 0; i < 7; i += 1) {
    const d = addDays(day("2026-10-26"), i);
    const eaten = options.eatenToday && i === 0;
    days[d] = {
      date: d,
      meals: {
        m: [{ id: `it-bowl-${i}`, kind: "recipe", ref: "t-bowl", qty: 2, eaten }],
        d: [{ id: `it-rice-${i}`, kind: "food", ref: "t-rice", qty: 100, eaten }],
      },
    };
  }
  return {
    app: "Engine",
    version: 3,
    exported: "2026-10-26T08:00:00.000Z",
    settings: { onboarded: true },
    foods: {
      "t-rice": foodOf("t-rice", "Test rice", per(350, 7, 78, 1), 1000, "C"),
      "t-chicken": foodOf("t-chicken", "Test chicken", per(110, 23, 0, 2), 400, "P"),
      "t-oil": foodOf("t-oil", "Test oil", per(900, 0, 0, 100), 500, "F"),
    },
    recipes: {
      "t-bowl": { id: "t-bowl", name: "Test bowl", servings: 2, meals: ["m"], source: "custom", note: "", ingredients: [{ food: "t-rice", g: 200 }, { food: "t-chicken", g: options.chickenInBowl }, { food: "t-oil", g: 10 }] },
    },
    days,
    shop: { checked: {}, extras: [], pantry: { "t-rice": { g: options.ricePantry } }, range: 7 },
  };
}

interface Imported {
  readonly plan: LegacyImportPlan;
  readonly foods: ReadonlyMap<string, Food>;
  readonly recipes: ReadonlyMap<string, Recipe>;
  readonly items: readonly PlanItem[];
  readonly log: readonly MealLogEntry[];
  readonly stock: readonly StockMovement[];
  /** legacy id -> Sinew food id */
  readonly foodId: (legacy: string) => string;
}

function importState(raw: unknown): Imported {
  const planned = planLegacyImport(raw, {});
  if (!planned.ok) throw new Error(planned.error.reason);
  const plan = planned.value;
  const of = <T>(collection: string, read: (data: unknown) => Result<T, string>): T[] => plan.records.filter((r) => r.collection === collection).map((r) => value(read(r.data)));
  const foods = of("foods", foodFromData);
  const recipes = of("recipes", recipeFromData);
  const byLegacyPath = (collection: string, path: string): string => {
    const found = plan.records.find((r) => r.collection === collection && r.legacyPath === path);
    if (found === undefined) throw new Error(`not imported: ${path}`);
    return found.id;
  };
  return {
    plan,
    foods: new Map(foods.map((f) => [f.id, f])),
    recipes: new Map(recipes.map((r) => [r.id, r])),
    items: of("plan_items", planItemFromData),
    log: of("meal_log", mealLogFromData),
    stock: of("stock_movements", movementFromData),
    foodId: (legacy) => byLegacyPath("foods", `foods/${legacy}`),
  };
}

describe("legacy import as a bridge: the old state, read back through Sinew, gives the numbers the old Engine printed", () => {
  const before = importState(legacyState({ chickenInBowl: 300, ricePantry: 600, eatenToday: false }));
  const T = day("2026-10-26");
  const last = day("2026-11-01");

  interface Row { need: number; covered: number; buy: number }
  function rowsOf(s: Imported): Record<string, Row> {
    const planned = value(toPlannedConsumption(s.items, s.recipes, fulfilledByLog(s.log)));
    const specs = [...s.foods.values()].map(stockSpecOf);
    const needs = value(shoppingNeeds(specs, s.stock, planned, T, last));
    const list = value(buildShoppingList(needs, s.foods, new Map()));
    const out: Record<string, Row> = {};
    for (const r of list.rows) out[r.foodId] = { need: r.needed.amount, covered: r.covered.amount, buy: r.toBuy.amount };
    return out;
  }

  it("S-35 equal: nothing is lost on the way in (every legacy item is a plan item, every food and recipe a record)", () => {
    // only the settings block has no Sinew collection yet (a stated importer decision), nothing of the nutrition data is set aside
    expect(before.plan.quarantine.map((q) => q.path)).toEqual(["settings#other"]);
    expect(before.plan.counts).toMatchObject({ foods: 3, recipes: 1, plan_items: 14, stock_movements: 1 });
    // the importer's own parity checks, run on this state, all hold
    expect(before.plan.parity.filter((c) => !c.matches)).toEqual([]);
    expect(before.plan.dayParity).toEqual([]);
  });

  it("S-36 equal: the totals of an imported day and week are the legacy ones", () => {
    // Engine, executed on the same state: dayTotals(day) = { kcal 1470, p 90, c 234, f 19 }
    const totals = value(dayTotals(before.items, T, before.foods, before.recipes));
    expect([totals.nutrients.kcal.total, totals.nutrients.protein.total, totals.nutrients.carbs.total, totals.nutrients.fat.total]).toEqual([1470, 90, 234, 19]);
    for (let i = 0; i < 7; i += 1) {
      const d = value(dayTotals(before.items, addDays(T, i), before.foods, before.recipes));
      expect(d.nutrients.kcal.total).toBe(1470);
    }
  });

  it("S-37 equal: the shopping list of the imported week with 600 g of rice at home", () => {
    // Engine, executed (scenario step 1): rice [need 2100, covered 600, buy 1500], chicken [2100, 0, 2100], oil [70, 0, 70]
    const rows = rowsOf(before);
    expect(rows[before.foodId("t-rice")]).toEqual({ need: 2100, covered: 600, buy: 1500 });
    expect(rows[before.foodId("t-chicken")]).toEqual({ need: 2100, covered: 0, buy: 2100 });
    expect(rows[before.foodId("t-oil")]).toEqual({ need: 70, covered: 0, buy: 70 });
  });

  it("S-38 equal: after the recipe is edited and today is eaten, the imported state gives the scenario's step 4 numbers", () => {
    // Engine, executed (scenario step 4, state after eating day 0 with chicken 400 g in the recipe and 300 g of rice left at home):
    //   rice [1800, 300, 1500], chicken [2400, 0, 2400], oil [60, 0, 60]; the eaten day is 1580 kcal
    const after = importState(legacyState({ chickenInBowl: 400, ricePantry: 300, eatenToday: true }));
    expect(after.log).toHaveLength(2);
    const rows = rowsOf(after);
    expect(rows[after.foodId("t-rice")]).toEqual({ need: 1800, covered: 300, buy: 1500 });
    expect(rows[after.foodId("t-chicken")]).toEqual({ need: 2400, covered: 0, buy: 2400 });
    expect(rows[after.foodId("t-oil")]).toEqual({ need: 60, covered: 0, buy: 60 });
    const eatenKcal = after.log.filter((e) => e.day === T).reduce((sum, e) => {
      const asItem = value(planItemFromData(planItemDataOf(after, e)));
      return sum + (value(dayTotals([asItem], T, after.foods, after.recipes)).nutrients.kcal.total);
    }, 0);
    expect(eatenKcal).toBe(200 * 3.5 + 400 * 1.1 + 10 * 9 + 100 * 3.5);
  });
});

describe("legacy import: the prices of the old Engine", () => {
  const withPrices = (prices: Record<string, unknown>): Imported => {
    const raw = legacyState({ chickenInBowl: 300, ricePantry: 600, eatenToday: false });
    const shop = raw["shop"] as Record<string, unknown>;
    return importState({ ...raw, shop: { ...shop, prices } });
  };

  it("S-39 equal: the imported prices give the cost the old Engine printed for the lunch (rice 100 g + chicken 200 g = EUR 2.60)", () => {
    // Engine, executed: rice EUR 2 / 1000 g, chicken EUR 6 / 500 g -> mealCost(lunch) = EUR 2.60 (domain half, S-12)
    const imported = withPrices({ "t-rice": { eur: 2, g: 1000, at: "2026-10-20" }, "t-chicken": { eur: 6, g: 500, at: "2026-10-20" } });
    expect(imported.plan.quarantine.map((q) => q.path)).toEqual(["settings#other"]);
    const prices = imported.plan.records.filter((r) => r.collection === "food_prices").map((r) => value(foodPriceFromData(r.data)));
    expect(prices).toHaveLength(2);
    const unit = (legacy: string) => prices.find((p) => p.foodId === imported.foodId(legacy))?.price;
    const rice = unit("t-rice");
    const chicken = unit("t-chicken");
    if (rice === undefined || chicken === undefined) throw new Error("price not imported");
    expect(rice.confirmed).toBe(true);
    const lunch = value(costOf(rice, value(createQuantity(100, "g")))).money.minor + value(costOf(chicken, value(createQuantity(200, "g")))).money.minor;
    expect(lunch).toBe(260);
    expect(100 * 0.002 + 200 * 0.012).toBeCloseTo(2.6, 12);
  });

  it("D-22 documented difference: a price without a day, the history and the per-store prices are not imported (legacy used all three)", () => {
    // Engine, executed: eurPerG works on `{ eur, g }` alone (the l214 fixture has no day) and takes the median of the last 5 purchases in `hist`.
    // The importer keeps one price per food and needs its day: a price without `at` is quarantined, a `hist` and the store prices `st` are warned about.
    const imported = withPrices({
      "t-rice": { eur: 2, g: 1000 },
      "t-chicken": { eur: 6, g: 500, at: "2026-10-20", hist: [{ eur: 1, g: 500 }, { eur: 6, g: 500 }], st: { s1: { eur: 5, g: 500 } } },
    });
    expect(imported.plan.quarantine.find((q) => q.path === "shop/prices/t-rice")?.reason).toBe("price: no valid day");
    expect(imported.plan.records.filter((r) => r.collection === "food_prices")).toHaveLength(1);
    const messages = imported.plan.warnings.filter((w) => w.path === "shop/prices/t-chicken").map((w) => w.message);
    expect(messages).toEqual(expect.arrayContaining([expect.stringContaining("per-store prices"), expect.stringContaining("price history")]));
  });
});

/** The plan item that a log entry points at, as stored data (the entry shares its shape). */
function planItemDataOf(s: Imported, entry: MealLogEntry): unknown {
  const planned = s.plan.records.find((r) => r.collection === "plan_items" && entry.plannedItemId === r.id);
  if (planned === undefined) throw new Error("log entry without its plan item");
  return planned.data;
}
