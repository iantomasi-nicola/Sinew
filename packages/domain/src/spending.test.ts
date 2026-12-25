import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, isIsoDate, mondayOf, type IsoDate } from "./calendar";
import { createFood, type Aisle, type Food } from "./food";
import { activeMovements, reversalMovement, type StockMovement } from "./ledger";
import { createPlanItem, weekTotals, type PlanItem } from "./mealplan";
import { createMoney, createPrice, type Money, type Price } from "./money";
import { createQuantity, type Quantity, type Unit } from "./quantity";
import type { Recipe } from "./recipe";
import type { Result } from "./result";
import { dueExtras, type ExtraItem } from "./shopping";
import { MAX_MEDIAN_WINDOW, observedPrices, addExtraSpend, planCostVsSpend, priceViews, recurringExtras, spendBy, type FoodPriceHistory, type SpendGroupBy } from "./spending";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const qty = (amount: number, unit: Unit = "g"): Quantity => value(createQuantity(amount, unit));
const eur = (cents: number): Money => value(createMoney(cents, "EUR"));
const usd = (cents: number): Money => value(createMoney(cents, "USD"));
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};

const food = (id: string, aisle: Aisle | null, extra: { pack?: number; piece?: number } = {}): Food =>
  value(createFood({
    id,
    name: id,
    basis: "g",
    per100: { kcal: 300 },
    source: "user",
    aisle,
    ...(extra.pack === undefined ? {} : { packSize: qty(extra.pack) }),
    ...(extra.piece === undefined ? {} : { pieceSize: qty(extra.piece) }),
  }));
const foods: ReadonlyMap<string, Food> = new Map([
  ["rice", food("rice", "pantry", { pack: 1000 })],
  ["chicken", food("chicken", "meat")],
  ["mystery", food("mystery", null)],
  ["egg", food("egg", "dairy", { piece: 60 })],
].map(([id, f]) => [id as string, f as Food]));

const buy = (id: string, foodId: string, d: string, grams: number, paid?: Money): StockMovement => ({
  id, foodId, day: day(d), kind: "purchase", quantity: qty(grams), ...(paid === undefined ? {} : { paid }),
});
const undo = (id: string, target: string, d: string): StockMovement => reversalMovement(id, "rice", day(d), target);

// ---------------------------------------------------------------------------------------------
describe("observedPrices", () => {
  const history = (ms: readonly StockMovement[], foodId = "rice"): FoodPriceHistory => {
    const found = value(observedPrices(ms, foods)).find((h) => h.foodId === foodId);
    if (found === undefined) throw new Error("no history");
    return found;
  };

  it("keeps what was paid for what was bought, observed and never confirmed", () => {
    const h = history([buy("a", "rice", "2026-10-01", 400, eur(199))]);
    const only = h.observations[0];
    expect(only?.price.money.minor).toBe(199);
    expect(only?.price.per).toEqual(qty(400));
    expect(only?.price.source).toBe("observed");
    expect(only?.price.confirmed).toBe(false);
    expect(only?.day).toBe("2026-10-01");
  });

  it("reads packs and pieces through the food's declared sizes", () => {
    const packs: StockMovement = { id: "p", foodId: "rice", day: day("2026-10-01"), kind: "purchase", quantity: qty(2, "pack"), paid: eur(380) };
    expect(history([packs]).observations[0]?.price.per).toEqual(qty(2000)); // 2 x 1000 g
    const eggs: StockMovement = { id: "e", foodId: "egg", day: day("2026-10-01"), kind: "purchase", quantity: qty(6, "piece"), paid: eur(210) };
    expect(history([eggs], "egg").observations[0]?.price.per).toEqual(qty(360)); // 6 x 60 g
  });

  it("refuses a pack of a food with no declared pack size, and an unknown food", () => {
    const noPack: StockMovement = { id: "p", foodId: "chicken", day: day("2026-10-01"), kind: "purchase", quantity: qty(1, "pack"), paid: eur(500) };
    expect(observedPrices([noPack], foods)).toEqual({ ok: false, error: "conversion-required" });
    expect(observedPrices([buy("x", "ghost", "2026-10-01", 100, eur(100))], foods)).toEqual({ ok: false, error: "unknown-food" });
  });

  it("an undone purchase does not count; a purchase with no price or paid 0 is no observation", () => {
    const ms = [
      buy("a", "rice", "2026-10-01", 1000, eur(200)),
      buy("b", "rice", "2026-10-02", 1000, eur(999)),
      undo("u", "b", "2026-10-03"),
      buy("c", "rice", "2026-10-04", 1000),
      buy("d", "rice", "2026-10-05", 1000, eur(0)),
    ];
    expect(history(ms).observations.map((o) => o.movementId)).toEqual(["a"]);
  });

  it("an undone purchase can leave a food with no history at all", () => {
    const ms = [buy("a", "rice", "2026-10-01", 1000, eur(200)), undo("u", "a", "2026-10-01")];
    expect(value(observedPrices(ms, foods))).toEqual([]);
  });

  it("never mixes currencies for the same food, but different foods may differ", () => {
    const mixed = [buy("a", "rice", "2026-10-01", 1000, eur(200)), buy("b", "rice", "2026-10-02", 1000, usd(200))];
    expect(observedPrices(mixed, foods)).toEqual({ ok: false, error: "currency-mismatch" });
    const apart = [buy("a", "rice", "2026-10-01", 1000, eur(200)), buy("b", "chicken", "2026-10-02", 1000, usd(900))];
    expect(value(observedPrices(apart, foods)).map((h) => h.foodId)).toEqual(["chicken", "rice"]);
  });

  it("newest first, ties on the same day by movement id, whatever the input order", () => {
    const a = buy("a", "rice", "2026-10-02", 1000, eur(100));
    const b = buy("b", "rice", "2026-10-02", 1000, eur(110));
    const c = buy("c", "rice", "2026-10-01", 1000, eur(120));
    expect(history([c, a, b]).observations.map((o) => o.movementId)).toEqual(["b", "a", "c"]);
  });

  it("rejects an invalid ledger (duplicate ids, undo of unknown)", () => {
    expect(observedPrices([buy("a", "rice", "2026-10-01", 1, eur(1)), buy("a", "rice", "2026-10-02", 1, eur(1))], foods)).toEqual({ ok: false, error: "duplicate-id" });
    expect(observedPrices([undo("u", "nope", "2026-10-02")], foods)).toEqual({ ok: false, error: "unknown-reversal" });
  });
});

describe("priceViews (last against median: two declared views)", () => {
  // The Engine case D-07: 1.00, 2.00, 5.00 EUR/kg, oldest to newest.
  const kg = [
    buy("a", "rice", "2026-10-01", 1000, eur(100)),
    buy("b", "rice", "2026-10-10", 1000, eur(200)),
    buy("c", "rice", "2026-10-20", 1000, eur(500)),
  ];
  const hist = (ms: readonly StockMovement[]): FoodPriceHistory => {
    const found = value(observedPrices(ms, foods))[0];
    if (found === undefined) throw new Error("no history");
    return found;
  };

  it("last is 5.00/kg, the median of the last 5 is 2.00/kg", () => {
    const v = value(priceViews(hist(kg), 5));
    expect(v.last?.price.money.minor).toBe(500);
    expect(v.median?.price.money.minor).toBe(200);
    expect(v.median?.movementId).toBe("b");
    expect(v.sampleSize).toBe(3);
  });

  it("the median looks only at the newest N purchases", () => {
    // sample of 2 = c (5.00) and b (2.00): ranked 2, 5, lower middle = 2.00
    expect(value(priceViews(hist(kg), 2)).median?.price.money.minor).toBe(200);
    // sample of 1 = c only
    expect(value(priceViews(hist(kg), 1)).median?.price.money.minor).toBe(500);
  });

  it("after undoing the newest purchase the views follow", () => {
    const v = value(priceViews(hist([...kg, undo("u", "c", "2026-10-21")]), 5));
    expect(v.last?.price.money.minor).toBe(200);
    expect(v.median?.price.money.minor).toBe(100); // 2 purchases: lower of the two middle ones
  });

  it("ranks by price per unit, not by the amount paid", () => {
    // 500 g for 1.50 (3.00/kg) is cheaper per kg than 1000 g for 2.50?? no: 2.50/kg is cheaper; ranking must use the unit price
    const ms = [
      buy("a", "rice", "2026-10-01", 500, eur(150)), // 3.00/kg
      buy("b", "rice", "2026-10-02", 1000, eur(250)), // 2.50/kg
      buy("c", "rice", "2026-10-03", 2000, eur(800)), // 4.00/kg
    ];
    expect(value(priceViews(hist(ms), 5)).median?.movementId).toBe("a");
  });

  it("an empty history has no views; a bad window is an error", () => {
    expect(value(priceViews({ foodId: "rice", observations: [] }, 5))).toEqual({ last: null, median: null, sampleSize: 0 });
    for (const bad of [0, -1, 1.5, Number.NaN, MAX_MEDIAN_WINDOW + 1]) {
      expect(priceViews(hist(kg), bad)).toEqual({ ok: false, error: "invalid-window" });
    }
  });

  it("refuses a history that mixes currencies", () => {
    const mixed: FoodPriceHistory = {
      foodId: "rice",
      observations: [
        { movementId: "a", day: day("2026-10-01"), price: value(createPrice(eur(100), qty(1000), "observed", day("2026-10-01"), false)) },
        { movementId: "b", day: day("2026-10-02"), price: value(createPrice(usd(100), qty(1000), "observed", day("2026-10-02"), false)) },
      ],
    };
    expect(priceViews(mixed, 5)).toEqual({ ok: false, error: "currency-mismatch" });
  });
});

// ---------------------------------------------------------------------------------------------
describe("spendBy", () => {
  // 2026-10-05 and 2026-10-12 are Mondays.
  const ms: StockMovement[] = [
    buy("m1", "rice", "2026-10-05", 1000, eur(200)),
    buy("m2", "chicken", "2026-10-06", 500, eur(450)),
    buy("m3", "rice", "2026-10-12", 1000, eur(300)),
    buy("m4", "rice", "2026-11-02", 1000, eur(700)),
    buy("m5", "chicken", "2026-10-06", 300), // paid unknown
    buy("m6", "rice", "2026-10-07", 1000, eur(999)),
    undo("u6", "m6", "2026-10-08"),
    { id: "c1", foodId: "rice", day: day("2026-10-09"), kind: "consumption", quantity: qty(100), paid: eur(5000) }, // not a purchase
  ];
  const october = { from: day("2026-10-01"), to: day("2026-10-31") };
  const report = (by: SpendGroupBy, m: readonly StockMovement[] = ms, p = october) => value(spendBy(m, foods, p, by));
  const summary = (by: SpendGroupBy) => report(by).groups.map((g) => [g.key, g.spent.minor, g.purchases]);

  it("by day: 2.00 + 4.50 + 3.00 = 9.50, the unpriced purchase apart, the undone one out", () => {
    const r = report("day");
    expect(summary("day")).toEqual([["2026-10-05", 200, 1], ["2026-10-06", 450, 1], ["2026-10-12", 300, 1]]);
    expect(r.total?.minor).toBe(950);
    expect(r.unpriced).toEqual({ count: 1, foodIds: ["chicken"] });
  });

  it("by week (from Monday): 200 + 450 on 5 Oct, 300 on 12 Oct", () => {
    expect(summary("week")).toEqual([["2026-10-05", 650, 2], ["2026-10-12", 300, 1]]);
  });

  it("by month", () => {
    expect(summary("month")).toEqual([["2026-10", 950, 3]]);
    const both = report("month", ms, { from: day("2026-10-01"), to: day("2026-11-30") });
    expect(both.groups.map((g) => [g.key, g.spent.minor])).toEqual([["2026-10", 950], ["2026-11", 700]]);
    expect(both.total?.minor).toBe(1650);
  });

  it("by food, highest first: rice 500, chicken 450", () => {
    expect(summary("food")).toEqual([["rice", 500, 2], ["chicken", 450, 1]]);
  });

  it("by aisle, highest first, a food with no aisle apart and last", () => {
    const withMystery = [...ms, buy("m7", "mystery", "2026-10-20", 100, eur(50))];
    expect(report("aisle", withMystery).groups.map((g) => [g.key, g.spent.minor])).toEqual([["pantry", 500], ["meat", 450], [null, 50]]);
  });

  it("the period is inclusive on both ends", () => {
    expect(report("day", ms, { from: day("2026-10-12"), to: day("2026-10-12") }).total?.minor).toBe(300);
    expect(report("day", ms, { from: day("2026-10-13"), to: day("2026-10-31") }).total).toBeNull();
  });

  it("nothing priced: the total is null, never 0; a purchase paid 0 is a real 0", () => {
    const none = report("day", [buy("a", "rice", "2026-10-05", 1000)]);
    expect(none.total).toBeNull();
    expect(none.groups).toEqual([]);
    expect(none.unpriced.count).toBe(1);
    const free = report("day", [buy("a", "rice", "2026-10-05", 1000, eur(0))]);
    expect(free.total?.minor).toBe(0);
    expect(free.groups).toEqual([{ key: "2026-10-05", spent: eur(0), purchases: 1 }]);
  });

  it("validates the period, the grouping and the currency", () => {
    expect(spendBy(ms, foods, { from: "2026-02-30" as IsoDate, to: day("2026-03-05") }, "day")).toEqual({ ok: false, error: "invalid-date" });
    expect(spendBy(ms, foods, { from: day("2026-10-31"), to: day("2026-10-01") }, "day")).toEqual({ ok: false, error: "invalid-period" });
    expect(spendBy(ms, foods, { from: day("2000-01-01"), to: day("2026-10-01") }, "day")).toEqual({ ok: false, error: "invalid-period" });
    expect(spendBy(ms, foods, october, "year" as SpendGroupBy)).toEqual({ ok: false, error: "invalid-group" });
    const mixed = [...ms, buy("m8", "rice", "2026-10-20", 100, usd(100))];
    expect(spendBy(mixed, foods, october, "day")).toEqual({ ok: false, error: "currency-mismatch" });
    // a different currency outside the period is not mixed in
    expect(spendBy(mixed, foods, { from: day("2026-10-01"), to: day("2026-10-19") }, "day").ok).toBe(true);
  });

  it("an unknown food is an error only where the food is needed (aisle)", () => {
    const ghost = [buy("g", "ghost", "2026-10-05", 100, eur(100))];
    expect(spendBy(ghost, foods, october, "aisle")).toEqual({ ok: false, error: "unknown-food" });
    expect(value(spendBy(ghost, foods, october, "food")).total?.minor).toBe(100);
  });

  it("does not change its input", () => {
    const copy = JSON.stringify(ms);
    report("week");
    expect(JSON.stringify(ms)).toBe(copy);
  });
});

// ---------------------------------------------------------------------------------------------
describe("addExtraSpend: what was paid for extras joins the total (SNW-2516)", () => {
  /*
    Week 2-8 Nov 2026. Foods: rice 4.00 EUR on the 3rd (a priced purchase) and one purchase without price.
    Extras: a 2.50 EUR extra on the 4th (typed), a 1.20 EUR one on the 5th (from the expected price), one on the 6th with no amount,
    and one on the 10th (outside the week).
    total = 4.00 + 2.50 + 1.20 = 7.70 EUR; unpriced = 1 (food) + 1 (extra) = 2; extras counted in the week: 3 (2 paid, 1 unpriced);
    paid at the expected price: 1.
  */
  const week = { from: day("2026-11-02"), to: day("2026-11-08") };
  const base = value(spendBy([], new Map(), week, "food"));
  const withFood = { ...base, total: eur(400), unpriced: { count: 1, foodIds: ["rice"] } };
  const buys = [
    { extraId: "a", day: day("2026-11-04"), paid: eur(250), paidSource: "typed" as const },
    { extraId: "b", day: day("2026-11-05"), paid: eur(120), paidSource: "expected" as const },
    { extraId: "c", day: day("2026-11-06") },
    { extraId: "a", day: day("2026-11-10"), paid: eur(999), paidSource: "typed" as const },
  ];
  it("adds the paid ones, counts the unpriced ones apart and says how many came from an expected price", () => {
    const merged = value(addExtraSpend(withFood, buys));
    expect(merged.report.total).toEqual(eur(770));
    expect(merged.report.unpriced).toEqual({ count: 2, foodIds: ["rice"] });
    expect(merged.report.groups).toEqual(withFood.groups);
    expect(merged.purchases).toBe(3);
    expect(merged.expected).toBe(1);
  });
  it("with only unpriced extras the total stays unknown (null), never 0; with none the report is unchanged", () => {
    const empty = { ...base, total: null };
    expect(value(addExtraSpend(empty, [{ extraId: "c", day: day("2026-11-06") }])).report.total).toBeNull();
    expect(value(addExtraSpend(withFood, [])).report).toEqual(withFood);
  });
  it("two currencies are an error, never mixed", () => {
    expect(addExtraSpend(withFood, [{ extraId: "a", day: day("2026-11-04"), paid: usd(100) }])).toEqual({ ok: false, error: "currency-mismatch" });
  });
});

describe("planCostVsSpend", () => {
  const monday = day("2026-10-26");
  const sunday = day("2026-11-01");
  const price = (cents: number): Price => value(createPrice(eur(cents), qty(1, "kg"), "user", day("2026-10-01"), true));
  const prices: ReadonlyMap<string, Price> = new Map([["rice", price(200)], ["chicken", price(1000)]]);
  const recipes: ReadonlyMap<string, Recipe> = new Map();
  const item = (id: string, d: string, foodId: string, grams: number): PlanItem =>
    value(createPlanItem({ id, day: day(d), slot: "lunch", ref: { kind: "food", foodId, quantity: qty(grams) } }));
  // rice 150 g at 2.00/kg = 0.30; chicken 200 g at 10.00/kg = 2.00; planned 2.30
  const items = [item("i1", "2026-10-26", "rice", 150), item("i2", "2026-10-27", "chicken", 200)];
  const plan = value(weekTotals(items, monday, foods, recipes, prices));
  const week = { from: monday, to: sunday };
  const spend = (ms: readonly StockMovement[]) => value(spendBy(ms, foods, week, "day"));

  it("planned 2.30 against 3.00 paid: over by 0.70", () => {
    const r = value(planCostVsSpend(plan, spend([buy("a", "rice", "2026-10-27", 1000, eur(300))])));
    expect(r.planned?.minor).toBe(230);
    expect(r.spent?.minor).toBe(300);
    expect(r.difference).toEqual({ direction: "over", amount: eur(70) });
    expect(r.partial).toBe(false);
    expect(r.week).toBe(monday);
  });

  it("under by 1.30 with 1.00 paid; even at exactly 2.30", () => {
    expect(value(planCostVsSpend(plan, spend([buy("a", "rice", "2026-10-27", 1000, eur(100))]))).difference).toEqual({ direction: "under", amount: eur(130) });
    expect(value(planCostVsSpend(plan, spend([buy("a", "rice", "2026-10-27", 1000, eur(130)), buy("b", "chicken", "2026-10-28", 100, eur(100))]))).difference)
      .toEqual({ direction: "even", amount: eur(0) });
  });

  it("purchases outside the week and undone ones do not count", () => {
    const ms = [buy("a", "rice", "2026-10-25", 1000, eur(300)), buy("b", "rice", "2026-10-28", 1000, eur(300)), undo("u", "b", "2026-10-28")];
    const r = value(planCostVsSpend(plan, spend(ms)));
    expect(r.spent?.minor).toBe(0);
    expect(r.difference).toEqual({ direction: "under", amount: eur(230) });
  });

  it("a purchase without a price makes it partial; only unpriced purchases leave the spent unknown", () => {
    const some = value(planCostVsSpend(plan, spend([buy("a", "rice", "2026-10-27", 1000, eur(300)), buy("b", "rice", "2026-10-28", 1000)])));
    expect(some.partial).toBe(true);
    expect(some.unpricedPurchases).toBe(1);
    expect(some.spent?.minor).toBe(300);
    const only = value(planCostVsSpend(plan, spend([buy("b", "rice", "2026-10-28", 1000)])));
    expect(only.spent).toBeNull();
    expect(only.difference).toBeNull();
    expect(only.partial).toBe(true);
  });

  it("a plan with an unpriced food is partial; a plan with no prices has no difference", () => {
    const withOil = value(weekTotals([...items, item("i3", "2026-10-28", "egg", 120)], monday, foods, recipes, prices));
    const r = value(planCostVsSpend(withOil, spend([buy("a", "rice", "2026-10-27", 1000, eur(300))])));
    expect(r.plannedPartial).toBe(true);
    expect(r.partial).toBe(true);
    expect(r.planned?.minor).toBe(230);
    const noPrices = value(weekTotals(items, monday, foods, recipes));
    const n = value(planCostVsSpend(noPrices, spend([buy("a", "rice", "2026-10-27", 1000, eur(300))])));
    expect(n.planned).toBeNull();
    expect(n.difference).toBeNull();
    expect(n.partial).toBe(false);
  });

  it("refuses a report for another period or another currency", () => {
    const other = value(spendBy([], foods, { from: day("2026-10-27"), to: day("2026-11-02") }, "day"));
    expect(planCostVsSpend(plan, other)).toEqual({ ok: false, error: "period-mismatch" });
    expect(planCostVsSpend(plan, spend([buy("a", "rice", "2026-10-27", 1000, usd(300))]))).toEqual({ ok: false, error: "currency-mismatch" });
  });
});

// ---------------------------------------------------------------------------------------------
describe("recurringExtras", () => {
  const extra = (id: string, repeatEveryDays?: number): ExtraItem => ({ id, name: id, ...(repeatEveryDays === undefined ? {} : { repeatEveryDays }) });
  const extras = [extra("detergent", 30), extra("bags", 7), extra("sponge"), extra("foil", 14), extra("broken", 0)];
  const bought = new Map<string, readonly IsoDate[]>([
    ["detergent", [day("2026-10-05"), day("2026-10-01")]],
    ["foil", [day("2026-10-20")]],
    ["sponge", [day("2026-10-01")]],
  ]);

  it("next due = last purchase + declared interval; never-bought first; no-repeat and invalid intervals left out", () => {
    const rows = value(recurringExtras(extras, bought));
    expect(rows.map((r) => [r.extra.id, r.lastBought, r.nextDue])).toEqual([
      ["bags", null, null],
      ["foil", "2026-10-20", "2026-11-03"], // 20 Oct + 14 d
      ["detergent", "2026-10-05", "2026-11-04"], // 5 Oct + 30 d
    ]);
  });

  it("agrees with dueExtras on every day", () => {
    const rows = value(recurringExtras(extras, bought));
    const last = new Map<string, IsoDate>([["detergent", day("2026-10-05")], ["foil", day("2026-10-20")], ["sponge", day("2026-10-01")]]);
    for (let i = 0; i < 40; i += 1) {
      const today = addDays(day("2026-10-01"), i);
      const due = new Set(dueExtras(extras, last, today).filter((e) => rows.some((r) => r.extra.id === e.id)).map((e) => e.id));
      const mine = new Set(rows.filter((r) => r.nextDue === null || r.nextDue <= today).map((r) => r.extra.id));
      expect(mine).toEqual(due);
    }
  });

  it("an invalid purchase day is an error", () => {
    expect(recurringExtras(extras, new Map([["foil", ["2026-13-01" as IsoDate]]]))).toEqual({ ok: false, error: "invalid-date" });
  });
});

// ---------------------------------------------------------------------------------------------
describe("properties", () => {
  const FOODS = ["rice", "chicken", "mystery", "egg"] as const;
  const start = day("2026-09-01");
  const purchase = fc.record({
    foodId: fc.constantFrom(...FOODS),
    offset: fc.integer({ min: 0, max: 89 }),
    grams: fc.integer({ min: 1, max: 3000 }),
    paid: fc.option(fc.integer({ min: 0, max: 20_000 }), { nil: undefined }),
    undone: fc.boolean(),
  });
  const scenario = fc.array(purchase, { minLength: 0, maxLength: 25 });
  const period = fc.record({ a: fc.integer({ min: 0, max: 89 }), b: fc.integer({ min: 0, max: 89 }) })
    .map(({ a, b }) => ({ from: addDays(start, a < b ? a : b), to: addDays(start, a < b ? b : a) }));
  const groupings = fc.constantFrom<SpendGroupBy>("day", "week", "month", "food", "aisle");

  type P = (typeof purchase) extends fc.Arbitrary<infer T> ? T : never;
  const build = (ps: readonly P[]): StockMovement[] => {
    const out: StockMovement[] = [];
    ps.forEach((p, i) => {
      out.push(buy(`m${String(i).padStart(3, "0")}`, p.foodId, addDays(start, p.offset), p.grams, p.paid === undefined ? undefined : eur(p.paid)));
      if (p.undone) out.push(undo(`u${String(i).padStart(3, "0")}`, `m${String(i).padStart(3, "0")}`, addDays(start, p.offset)));
    });
    return out;
  };
  const reorder = <T,>(xs: readonly T[], keys: readonly number[]): T[] =>
    xs.map((x, i) => ({ x, k: (keys[i % (keys.length === 0 ? 1 : keys.length)] ?? 0) * 1000 + i })).sort((a, b) => a.k - b.k).map((e) => e.x);

  it("the groups add up to the total, and to an independent fold of the raw purchases", () => {
    fc.assert(fc.property(scenario, period, groupings, (ps, per, by) => {
      const r = value(spendBy(build(ps), foods, per, by));
      const standing = ps.filter((p) => !p.undone && addDays(start, p.offset) >= per.from && addDays(start, p.offset) <= per.to);
      const priced = standing.filter((p) => p.paid !== undefined);
      const expected = priced.reduce((s, p) => s + (p.paid ?? 0), 0);
      expect(r.total === null ? null : r.total.minor).toBe(priced.length === 0 ? null : expected);
      expect(r.groups.reduce((s, g) => s + g.spent.minor, 0)).toBe(expected);
      expect(r.groups.reduce((s, g) => s + g.purchases, 0)).toBe(priced.length);
      expect(r.unpriced.count).toBe(standing.length - priced.length);
    }));
  });

  it("the order of the input does not matter", () => {
    fc.assert(fc.property(scenario, period, groupings, fc.array(fc.nat(), { maxLength: 30 }), (ps, per, by, keys) => {
      const ms = build(ps);
      expect(value(spendBy(reorder(ms, keys), foods, per, by))).toEqual(value(spendBy(ms, foods, per, by)));
      expect(value(observedPrices(reorder(ms, keys), foods))).toEqual(value(observedPrices(ms, foods)));
    }));
  });

  it("a reversal cancels its purchase: the same as if it had never been recorded", () => {
    fc.assert(fc.property(scenario.filter((x) => x.length > 0), fc.nat(), period, groupings, (ps, pick, per, by) => {
      const k = pick % ps.length;
      const target = ps[k];
      if (target === undefined || target.undone) return;
      const base = build(ps.map((p, i) => (i === k ? { ...p, undone: true } : p)));
      const without = build(ps.filter((_, i) => i !== k));
      expect(value(spendBy(base, foods, per, by)).total).toEqual(value(spendBy(without, foods, per, by)).total);
      // ids shift when an element is removed, so compare what was observed, not the ids
      const seen = (ms: readonly StockMovement[]) =>
        value(observedPrices(ms, foods)).flatMap((h) => h.observations.map((o) => `${h.foodId}|${o.day}|${o.price.money.minor}|${o.price.per.amount}`)).sort();
      expect(seen(base)).toEqual(seen(without));
      expect(value(activeMovements(base)).some((m) => m.id === `m${String(k).padStart(3, "0")}`)).toBe(false);
    }));
  });

  it("the weekly groups are Mondays and every purchase lands in the week that holds its day", () => {
    fc.assert(fc.property(scenario, period, (ps, per) => {
      const r = value(spendBy(build(ps), foods, per, "week"));
      for (const g of r.groups) expect(g.key !== null && mondayOf(g.key as IsoDate) === g.key).toBe(true);
    }));
  });

  it("the last view is the newest observation and the median is one of the last N, between their cheapest and dearest", () => {
    fc.assert(fc.property(scenario, fc.integer({ min: 1, max: 8 }), (ps, n) => {
      for (const h of value(observedPrices(build(ps), foods))) {
        const v = value(priceViews(h, n));
        const sample = h.observations.slice(0, n);
        expect(v.last).toBe(sample[0]);
        expect(sample).toContain(v.median);
        const units = sample.map((o) => o.price.money.minor / o.price.per.amount);
        if (v.median === null) continue;
        const mid = v.median.price.money.minor / v.median.price.per.amount;
        expect(mid).toBeGreaterThanOrEqual(units.reduce((a, b) => (a < b ? a : b)));
        expect(mid).toBeLessThanOrEqual(units.reduce((a, b) => (a > b ? a : b)));
        expect(v.sampleSize).toBe(sample.length);
      }
    }));
  });
});

describe("activeMovements and mondayOf (used by the reports)", () => {
  it("drops undone movements whatever the day of the undo, tolerates a repeated undo, keeps the input order", () => {
    const a = buy("a", "rice", "2026-10-01", 1, eur(1));
    const b = buy("b", "rice", "2026-10-02", 1, eur(1));
    const c = buy("c", "rice", "2026-10-03", 1, eur(1));
    const ms = [c, undo("u1", "a", "2026-12-01"), a, undo("u2", "a", "2026-12-02"), b];
    expect(value(activeMovements(ms)).map((m) => m.id)).toEqual(["c", "b"]);
    expect(activeMovements([undo("u", "ghost", "2026-10-01")])).toEqual({ ok: false, error: "unknown-reversal" });
    expect(activeMovements([a, undo("u", "a", "2026-10-02"), undo("v", "u", "2026-10-03")])).toEqual({ ok: false, error: "reversal-of-reversal" });
  });

  it("the Monday of any day of the week, by hand: 26 Oct 2026 is a Monday", () => {
    expect(mondayOf(day("2026-10-26"))).toBe("2026-10-26");
    expect(mondayOf(day("2026-11-01"))).toBe("2026-10-26");
    expect(mondayOf(day("2026-11-02"))).toBe("2026-11-02");
    expect(mondayOf(day("2026-01-01"))).toBe("2025-12-29"); // across the year
  });
});
