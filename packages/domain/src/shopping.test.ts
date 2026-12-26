import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, isIsoDate, type IsoDate } from "./calendar";
import { createFood, type Food } from "./food";
import { reversalMovement, type FoodStockSpec, type StockMovement } from "./ledger";
import { confirmPrice, createMoney, createPrice, type Money, type Price, type PriceSource } from "./money";
import { projectFood, shoppingNeeds, type PlannedConsumption } from "./projection";
import { createQuantity, type Quantity, type Unit } from "./quantity";
import type { Result } from "./result";
import { buildShoppingList, dueExtras, nextDueDay, purchaseMovement, shoppingTotal, stockSpecOf, type ExtraItem, type ShoppingList } from "./shopping";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const qty = (amount: number, unit: Unit = "g"): Quantity => value(createQuantity(amount, unit));
const eur = (cents: number): Money => value(createMoney(cents, "EUR"));
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const today = day("2026-10-27");
const until = day("2026-11-02");

const food = (id: string, packGrams?: number): Food =>
  value(createFood({ id, name: id, basis: "g", per100: { kcal: 350 }, source: "user", ...(packGrams === undefined ? {} : { packSize: qty(packGrams) }) }));
const price = (cents: number, per: Quantity, source: PriceSource = "user", confirmed = true): Price =>
  value(createPrice(eur(cents), per, source, day("2026-10-01"), confirmed));
const spec = (foodId: string): FoodStockSpec => ({ foodId, baseUnit: "g" });
const bought = (id: string, foodId: string, amount: number): StockMovement => ({ id, foodId, day: day("2026-10-26"), kind: "purchase", quantity: qty(amount) });
const planned = (id: string, foodId: string, d: string, amount: number): PlannedConsumption => ({ id, foodId, day: day(d), quantity: qty(amount) });

function deepFreeze<T>(x: T): T {
  if (typeof x === "object" && x !== null) {
    for (const v of Object.values(x)) deepFreeze(v);
    Object.freeze(x);
  }
  return x;
}

function listFor(foods: readonly Food[], prices: Map<string, Price>, movements: readonly StockMovement[], plan: readonly PlannedConsumption[]): ShoppingList {
  const projections = value(shoppingNeeds(foods.map((f) => spec(f.id)), movements, plan, today, until));
  return value(buildShoppingList(projections, new Map(foods.map((f) => [f.id, f])), prices));
}

describe("rice: 1 kg at home against a 1.4 kg plan", () => {
  // Plan 1000 + 400 = 1400 g; at home 1000 g; covered 1000 g; to buy 1400 - 1000 = 400 g (no pack: exact).
  // Price 2.00 EUR/kg: 400 g = 0.4 kg * 200 = 80 cents.
  const rice = food("rice");
  const list = listFor([rice], new Map([["rice", price(200, qty(1, "kg"))]]), [bought("b1", "rice", 1000)], [planned("p1", "rice", "2026-10-27", 1000), planned("p2", "rice", "2026-10-30", 400)]);

  it("buys exactly 400 g, with nothing left over", () => {
    const row = list.rows[0];
    expect(list.rows).toHaveLength(1);
    expect([row?.needed.amount, row?.covered.amount, row?.toBuy.amount]).toEqual([1400, 1000, 400]);
    expect(row?.firstShortfall).toBe("2026-10-30");
    expect(row?.purchase).toEqual({ packs: null, quantity: qty(400), leftover: qty(0) });
    expect(row?.cost?.money.minor).toBe(80);
  });

  it("a fully covered food is not in the list but is listed as covered by home", () => {
    const covered = listFor([rice], new Map(), [bought("b1", "rice", 1000)], [planned("p1", "rice", "2026-10-28", 600)]);
    expect(covered.rows).toEqual([]);
    expect(covered.missingPrice).toEqual([]);
    expect(covered.coveredByHome).toEqual([{ foodId: "rice", needed: qty(600), covered: qty(600), firstShortfall: null, fullyCovered: true }]);
  });
});

describe("pasta sold in 500 g packs", () => {
  // Plan 700 + 500 = 1200 g, nothing at home: 1200 / 500 = 2.4 packs, rounded up to 3 packs = 1500 g, leftover 1500 - 1200 = 300 g.
  const pasta = food("pasta", 500);
  const plan = [planned("p1", "pasta", "2026-10-27", 700), planned("p2", "pasta", "2026-10-29", 500)];

  it("a price per pack: 3 packs cost 3 x 1.20 EUR = 3.60 EUR", () => {
    const list = listFor([pasta], new Map([["pasta", price(120, qty(1, "pack"))]]), [], plan);
    const row = list.rows[0];
    expect(row?.toBuy.amount).toBe(1200);
    expect(row?.purchase.packs).toBe(3);
    expect(row?.purchase.quantity.amount).toBe(1500);
    expect(row?.purchase.leftover.amount).toBe(300);
    expect(row?.cost?.money.minor).toBe(360);
  });

  it("a price per kilo gives the same cost for the whole packs: 1.5 kg x 2.40 EUR = 3.60 EUR (not 1.2 kg x 2.40 = 2.88)", () => {
    const list = listFor([pasta], new Map([["pasta", price(240, qty(1, "kg"))]]), [], plan);
    expect(list.rows[0]?.cost?.money.minor).toBe(360);
  });

  it("an exact multiple needs no extra pack: 1000 g = exactly 2 packs, leftover 0", () => {
    const list = listFor([pasta], new Map(), [], [planned("p1", "pasta", "2026-10-27", 1000)]);
    expect(list.rows[0]?.purchase.packs).toBe(2);
    expect(list.rows[0]?.purchase.leftover.amount).toBe(0);
  });
});

describe("totals", () => {
  const rice = food("rice");
  const oil = food("oil");
  const plan = [planned("p1", "rice", "2026-10-27", 500), planned("p2", "oil", "2026-10-27", 250)];

  it("a food without a price is declared missing and the total is partial, never free", () => {
    // rice 500 g at 2.00 EUR/kg = 100 cents; oil has no price.
    const list = listFor([rice, oil], new Map([["rice", price(200, qty(1, "kg"))]]), [], plan);
    expect(list.rows.find((r) => r.foodId === "oil")?.cost).toBeNull();
    expect(list.missingPrice).toEqual(["oil"]);
    const total = value(shoppingTotal(list, "EUR"));
    expect(total.cost).toEqual({ money: eur(100), estimated: false });
    expect(total.partial).toBe(true);
    expect(total.missingPrice).toEqual(["oil"]);
  });

  it("everything priced: complete total", () => {
    // rice 100 cents + oil 250 g at 8.00 EUR/kg = 0.25 * 800 = 200 cents.
    const list = listFor([rice, oil], new Map([["rice", price(200, qty(1, "kg"))], ["oil", price(800, qty(1, "kg"))]]), [], plan);
    const total = value(shoppingTotal(list, "EUR"));
    expect([total.cost.money.minor, total.partial, total.cost.estimated]).toEqual([300, false, false]);
  });

  it("an AI price marks the total as estimated, even after the user confirms it", () => {
    const ai = price(200, qty(1, "kg"), "ai-estimate", false);
    const unconfirmed = value(shoppingTotal(listFor([rice], new Map([["rice", ai]]), [], plan.slice(0, 1)), "EUR"));
    expect(unconfirmed.cost).toEqual({ money: eur(100), estimated: true });
    const confirmed = value(shoppingTotal(listFor([rice], new Map([["rice", confirmPrice(ai)]]), [], plan.slice(0, 1)), "EUR"));
    expect(confirmed.cost.estimated).toBe(true);
  });

  it("a total in another currency than the prices is an error, not a silent sum", () => {
    const list = listFor([rice], new Map([["rice", price(200, qty(1, "kg"))]]), [], plan.slice(0, 1));
    expect(shoppingTotal(list, "USD")).toEqual({ ok: false, error: "currency-mismatch" });
  });

  it("an unknown food is an error", () => {
    const projections = value(shoppingNeeds([spec("rice")], [], plan.slice(0, 1), today, until));
    expect(buildShoppingList(projections, new Map(), new Map())).toEqual({ ok: false, error: "unknown-food" });
  });
});

describe("buying and undoing", () => {
  type Item = { packGrams: number | undefined; stock: number; entries: { offset: number; amount: number }[] };
  const generated: fc.Arbitrary<Item> = fc.record({
    packGrams: fc.option(fc.integer({ min: 50, max: 1000 }), { nil: undefined }),
    stock: fc.integer({ min: 0, max: 3000 }),
    entries: fc.array(fc.record({ offset: fc.integer({ min: 0, max: 6 }), amount: fc.integer({ min: 1, max: 2000 }) }), { minLength: 1, maxLength: 5 }),
  });

  function scenario(items: readonly Item[]) {
    const foods = items.map((item, i) => food(`f${i}`, item.packGrams));
    const movements = items.flatMap((item, i) => (item.stock > 0 ? [bought(`s${i}`, `f${i}`, item.stock)] : []));
    const plan = items.flatMap((item, i) => item.entries.map((e, j) => planned(`p${i}-${j}`, `f${i}`, addDays(today, e.offset), e.amount)));
    return { foods, movements, plan };
  }
  const reproject = (foods: readonly Food[], movements: readonly StockMovement[], plan: readonly PlannedConsumption[]) =>
    foods.map((f) => value(projectFood(spec(f.id), movements, plan, today, until)));

  it("after recording the purchases the list is empty: bought >= to buy, leftover under one pack", () => {
    fc.assert(
      fc.property(fc.array(generated, { minLength: 1, maxLength: 4 }), (items) => {
        const { foods, movements, plan } = scenario(items);
        const list = listFor(foods, new Map(), movements, plan);
        const purchases = list.rows.map((row, k) => value(purchaseMovement(`buy${k}`, row, row.purchase.quantity, today)));
        for (const row of list.rows) {
          const pack = foods.find((f) => f.id === row.foodId)?.packSize ?? null;
          expect(row.purchase.quantity.amount).toBeGreaterThanOrEqual(row.toBuy.amount);
          if (pack === null) expect(row.purchase.leftover.amount).toBe(0);
          else {
            expect(Number.isInteger(row.purchase.packs)).toBe(true);
            expect(row.purchase.leftover.amount).toBeLessThan(pack.amount);
          }
        }
        const after = reproject(foods, [...movements, ...purchases], plan);
        for (const projection of after) expect(projection.toBuy.amount).toBeLessThan(1e-6);
        const relisted = value(buildShoppingList(after, new Map(foods.map((f) => [f.id, f])), new Map()));
        expect(relisted.rows).toEqual([]);
      }),
    );
  });

  it("undoing a purchase with a reversal brings the amount to buy back", () => {
    fc.assert(
      fc.property(fc.array(generated, { minLength: 1, maxLength: 3 }), (items) => {
        const { foods, movements, plan } = scenario(items);
        const before = reproject(foods, movements, plan).map((p) => p.toBuy.amount);
        const list = listFor(foods, new Map(), movements, plan);
        const purchases = list.rows.map((row, k) => value(purchaseMovement(`buy${k}`, row, row.purchase.quantity, today)));
        const undone = purchases.map((m, k) => reversalMovement(`undo${k}`, m.foodId, today, m.id));
        const after = reproject(foods, [...movements, ...purchases, ...undone], plan).map((p) => p.toBuy.amount);
        expect(after).toEqual(before);
      }),
    );
  });

  it("a worked purchase: 3 packs of pasta recorded, then reversed (1200 g to buy -> 0 -> 1200 g)", () => {
    const pasta = food("pasta", 500);
    const plan = [planned("p1", "pasta", "2026-10-27", 1200)];
    const row = value(buildShoppingList([value(projectFood(spec("pasta"), [], plan, today, until))], new Map([["pasta", pasta]]), new Map())).rows[0];
    if (row === undefined) throw new Error("row expected");
    const buy = value(purchaseMovement("buy1", row, row.purchase.quantity, today, eur(360)));
    expect(buy).toEqual({ id: "buy1", foodId: "pasta", day: today, kind: "purchase", quantity: qty(1500), paid: eur(360) });
    expect(value(projectFood(spec("pasta"), [buy], plan, today, until)).toBuy.amount).toBe(0);
    const undone = value(projectFood(spec("pasta"), [buy, reversalMovement("u1", "pasta", today, "buy1")], plan, today, until));
    expect(undone.toBuy.amount).toBe(1200);
  });

  it("refuses a purchase of nothing and omits `paid` when not given", () => {
    const row = { foodId: "rice" };
    expect(purchaseMovement("x", row, qty(0), today)).toEqual({ ok: false, error: "invalid-quantity" });
    expect("paid" in value(purchaseMovement("x", row, qty(5), today))).toBe(false);
  });
});

describe("purity", () => {
  it("does not mutate the list, the projections, the ledger, the plan or the foods", () => {
    const pasta = food("pasta", 500);
    const rice = food("rice");
    const movements = deepFreeze([bought("b1", "rice", 100)]);
    const plan = deepFreeze([planned("p1", "pasta", "2026-10-27", 1200), planned("p2", "rice", "2026-10-28", 300)]);
    const projections = deepFreeze(value(shoppingNeeds([spec("pasta"), spec("rice")], movements, plan, today, until)).map((p) => p));
    const foods = deepFreeze(new Map([["pasta", pasta], ["rice", rice]]));
    const prices = deepFreeze(new Map([["pasta", price(120, qty(1, "pack"))]]));
    const list = deepFreeze(value(buildShoppingList(projections, foods, prices)));
    expect(() => shoppingTotal(list, "EUR")).not.toThrow();
    const row = list.rows[0];
    if (row === undefined) throw new Error("row expected");
    expect(() => purchaseMovement("x", row, row.purchase.quantity, today)).not.toThrow();
    expect(list.rows.map((r) => r.foodId)).toEqual(["pasta", "rice"]);
    expect(movements).toHaveLength(1);
  });
});

describe("extras that are not food", () => {
  const soap: ExtraItem = { id: "soap", name: "Soap", repeatEveryDays: 7 };
  const lamp: ExtraItem = { id: "lamp", name: "Lamp" };
  const last = new Map([["soap", day("2026-10-20")], ["lamp", day("2026-01-01")]]);
  const due = (d: string, ...items: ExtraItem[]) => dueExtras(items, last, day(d)).map((e) => e.id);

  it("never bought: due, with or without a repeat", () => {
    expect(dueExtras([soap, lamp], new Map(), today).map((e) => e.id)).toEqual(["soap", "lamp"]);
  });

  it("bought on 20 Oct with a 7-day repeat: not due on the 26th (6 days), due on the 27th (7) and after", () => {
    expect(due("2026-10-26", soap)).toEqual([]);
    expect(due("2026-10-27", soap)).toEqual(["soap"]);
    expect(due("2026-10-28", soap)).toEqual(["soap"]);
  });

  it("bought on the same day: not due; without a repeat, once bought it is never due again", () => {
    expect(due("2026-10-20", soap)).toEqual([]);
    expect(due("2030-01-01", lamp)).toEqual([]);
  });

  it("the interval crosses month and leap-day boundaries by calendar days", () => {
    const last29 = new Map([["soap", day("2028-02-25")]]);
    expect(dueExtras([soap], last29, day("2028-03-02")).map((e) => e.id)).toEqual([]);
    expect(dueExtras([soap], last29, day("2028-03-03")).map((e) => e.id)).toEqual(["soap"]);
  });
});

describe("dueExtras ignores a repeat interval that makes no sense", () => {
  it.each([0, -3, 2.5, Number.NaN])("repeat %s on an already bought extra is not due", (every) => {
    const day = (s: string) => s as never;
    const due = dueExtras([{ id: "bin-bags", name: "Bin bags", repeatEveryDays: every }], new Map([["bin-bags", day("2026-10-01")]]), day("2026-12-01"));
    expect(due).toEqual([]);
  });
});

describe("stockSpecOf", () => {
  it("counts a food in its basis unit with its piece and pack sizes, so pieces, packs and grams are one stock", () => {
    const eggs = value(createFood({ id: "eggs", name: "Eggs", basis: "g", per100: { kcal: 140 }, source: "user", pieceSize: qty(60), packSize: qty(360) }));
    const spec = stockSpecOf(eggs);
    expect(spec).toMatchObject({ foodId: "eggs", baseUnit: "g" });
    expect(spec.conversions).toHaveLength(2);
    const plain = stockSpecOf(food("rice"));
    expect(plain).toEqual({ foodId: "rice", baseUnit: "g" });
  });
});

describe("when an extra comes back (SNW-842)", () => {
  it("is the last purchase plus the interval; never for one without a repeat or never bought", () => {
    const soap: ExtraItem = { id: "soap", name: "Soap", repeatEveryDays: 7 };
    expect(nextDueDay(soap, day("2026-10-20"))).toBe("2026-10-27");
    expect(nextDueDay(soap, day("2028-02-25"))).toBe("2028-03-03");
    expect(nextDueDay(soap, undefined)).toBeNull();
    expect(nextDueDay({ id: "lamp", name: "Lamp" }, day("2026-01-01"))).toBeNull();
  });
  it("agrees with dueExtras: due exactly on that day, not the day before", () => {
    const soap: ExtraItem = { id: "soap", name: "Soap", repeatEveryDays: 5 };
    const bought = day("2026-10-20");
    const next = nextDueDay(soap, bought);
    expect(next).not.toBeNull();
    if (next === null) return;
    expect(dueExtras([soap], new Map([["soap", bought]]), next)).toHaveLength(1);
    expect(dueExtras([soap], new Map([["soap", bought]]), addDays(next, -1))).toHaveLength(0);
  });
});
