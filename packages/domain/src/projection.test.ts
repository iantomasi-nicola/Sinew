import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, isIsoDate, type IsoDate } from "./calendar";
import { consumptionMovement, stockLevel, type FoodStockSpec, type StockMovement } from "./ledger";
import { projectFood, shoppingNeeds, type PlannedConsumption } from "./projection";
import { createConversion, createQuantity, type Quantity, type Unit } from "./quantity";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const qty = (amount: number, unit: Unit = "g"): Quantity => value(createQuantity(amount, unit));
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const rice: FoodStockSpec = { foodId: "rice", baseUnit: "g" };
const today = day("2026-10-27");
const plan = (id: string, d: string, amount: number, fulfilledBy?: string): PlannedConsumption => ({
  id, foodId: "rice", day: day(d), quantity: qty(amount), ...(fulfilledBy === undefined ? {} : { fulfilledBy }),
});
const bought = (amount: number): StockMovement => ({ id: "b1", foodId: "rice", day: day("2026-10-26"), kind: "purchase", quantity: qty(amount) });

function deepFreeze<T>(x: T): T {
  if (typeof x === "object" && x !== null) {
    for (const v of Object.values(x)) deepFreeze(v);
    Object.freeze(x);
  }
  return x;
}

describe("a 7-day plan against the stock, worked out by hand", () => {
  // 1 kg at home. Plan: 400 g (Tue 27), 400 g (Thu 29), 400 g (Sat 31), 200 g (Sun 1 Nov).
  const entries = [plan("p1", "2026-10-27", 400), plan("p2", "2026-10-29", 400), plan("p3", "2026-10-31", 400), plan("p4", "2026-11-01", 200)];
  const result = value(projectFood(rice, [bought(1000)], entries, today, day("2026-11-02")));

  it("covers the first two days fully, half of the third, nothing of the last", () => {
    expect(result.startStock).toEqual(qty(1000));
    expect(result.days.map((d) => [d.day, d.covered.amount, d.toBuy.amount, d.stockAfter.amount])).toEqual([
      ["2026-10-27", 400, 0, 600],
      ["2026-10-29", 400, 0, 200],
      ["2026-10-31", 200, 200, 0],
      ["2026-11-01", 0, 200, 0],
    ]);
  });

  it("totals: planned 1400 = covered 1000 + to buy 400, first shortfall on 31 October", () => {
    expect([result.planned.amount, result.covered.amount, result.toBuy.amount]).toEqual([1400, 1000, 400]);
    expect(result.firstShortfall).toBe("2026-10-31");
  });
});

describe("a projection never changes the real stock", () => {
  it("leaves frozen inputs untouched and the ledger answers the same before and after", () => {
    const ledger = deepFreeze([bought(1000)]);
    const entries = deepFreeze([plan("p1", "2026-10-28", 300)]);
    const before = stockLevel(ledger, rice, today);
    const proj = projectFood(rice, ledger, entries, today, day("2026-11-03"));
    expect(proj.ok).toBe(true);
    expect(stockLevel(ledger, rice, today)).toEqual(before);
    expect(ledger).toHaveLength(1);
    expect(entries).toHaveLength(1);
  });

  it("only eating for real lowers the stock: the entry then stops reserving", () => {
    const entries = [plan("p1", "2026-10-28", 300)];
    expect(value(projectFood(rice, [bought(1000)], entries, today, day("2026-11-03"))).days[0]?.stockAfter).toEqual(qty(700));
    const eaten = [bought(1000), consumptionMovement("c1", "rice", day("2026-10-27"), qty(300))];
    const fulfilled = [plan("p1", "2026-10-28", 300, "c1")];
    const after = value(projectFood(rice, eaten, fulfilled, today, day("2026-11-03")));
    expect(after.startStock).toEqual(qty(700));
    expect(after.days).toEqual([]);
    expect(after.planned).toEqual(qty(0));
  });
});

describe("windows and edges", () => {
  it("ignores planned entries before today and after the window, and counts both ends", () => {
    const entries = [plan("past", "2026-10-26", 999), plan("a", "2026-10-27", 100), plan("b", "2026-10-30", 100), plan("late", "2026-10-31", 999)];
    const r = value(projectFood(rice, [bought(1000)], entries, today, day("2026-10-30")));
    expect(r.planned).toEqual(qty(200));
  });

  it("the same day is aggregated and a window ending before today is refused", () => {
    const r = value(projectFood(rice, [bought(150)], [plan("a", "2026-10-28", 100), plan("b", "2026-10-28", 100)], today, day("2026-10-28")));
    expect(r.days).toHaveLength(1);
    expect(r.days[0]?.toBuy).toEqual(qty(50));
    expect(projectFood(rice, [], [], today, day("2026-10-26"))).toEqual({ ok: false, error: "invalid-window" });
  });

  it("with no stock at all everything must be bought", () => {
    const r = value(projectFood(rice, [], [plan("a", "2026-10-28", 250)], today, day("2026-10-30")));
    expect([r.covered.amount, r.toBuy.amount]).toEqual([0, 250]);
  });

  it("plans in packs against stock in pieces use the declared conversion", () => {
    const eggs: FoodStockSpec = { foodId: "eggs", baseUnit: "piece", conversions: [value(createConversion(qty(1, "pack"), qty(6, "piece")))] };
    const stock: StockMovement[] = [{ id: "b", foodId: "eggs", day: day("2026-10-26"), kind: "purchase", quantity: qty(1, "pack") }];
    const entries: PlannedConsumption[] = [{ id: "p", foodId: "eggs", day: day("2026-10-28"), quantity: qty(8, "piece") }];
    const r = value(projectFood(eggs, stock, entries, today, day("2026-10-30")));
    expect([r.covered.amount, r.toBuy.amount]).toEqual([6, 2]);
  });
});

describe("shopping needs across foods", () => {
  it("lists only planned foods, sorted, each with its own projection", () => {
    const pasta: FoodStockSpec = { foodId: "pasta", baseUnit: "g" };
    const unused: FoodStockSpec = { foodId: "oil", baseUnit: "ml" };
    const entries: PlannedConsumption[] = [
      plan("r", "2026-10-28", 100),
      { id: "p", foodId: "pasta", day: day("2026-10-28"), quantity: qty(200) },
    ];
    const list = value(shoppingNeeds([rice, pasta, unused], [bought(60)], entries, today, day("2026-10-30")));
    expect(list.map((f) => f.foodId)).toEqual(["pasta", "rice"]);
    expect(list[0]?.toBuy).toEqual(qty(200));
    expect(list[1]?.toBuy).toEqual(qty(40));
  });
});

describe("properties of the projection", () => {
  const caseArb = fc.record({
    stock: fc.integer({ min: 0, max: 5000 }),
    entries: fc.array(fc.record({ offset: fc.integer({ min: -3, max: 12 }), amount: fc.integer({ min: 1, max: 900 }), eaten: fc.boolean() }), { maxLength: 30 }),
    span: fc.integer({ min: 0, max: 14 }),
  });

  it("planned = covered + to buy, stock never negative, stock after = start - covered, per day and in total", () => {
    fc.assert(
      fc.property(caseArb, ({ stock, entries, span }) => {
        const ledger = stock > 0 ? [bought(stock)] : [];
        const planned = entries.map((e, i) => plan(`p${i}`, addDays(today, e.offset), e.amount, e.eaten ? "gone" : undefined));
        const r = value(projectFood(rice, ledger, planned, today, addDays(today, span)));
        let left = stock;
        for (const d of r.days) {
          expect(d.planned.amount).toBe(d.covered.amount + d.toBuy.amount);
          left -= d.covered.amount;
          expect(d.stockAfter.amount).toBe(left);
          expect(d.stockAfter.amount).toBeGreaterThanOrEqual(0);
          expect(d.covered.amount).toBeLessThanOrEqual(d.planned.amount);
        }
        expect(r.planned.amount).toBe(r.covered.amount + r.toBuy.amount);
        expect(r.covered.amount).toBeLessThanOrEqual(stock);
        const expected = planned.filter((p) => p.fulfilledBy === undefined && p.day >= today && p.day <= addDays(today, span)).reduce((s, p) => s + p.quantity.amount, 0);
        expect(r.planned.amount).toBe(expected);
      }),
      { seed: 20261101, numRuns: 400 },
    );
  });

  it("a larger stock never increases what must be bought", () => {
    fc.assert(
      fc.property(caseArb, fc.integer({ min: 1, max: 3000 }), ({ stock, entries, span }, extra) => {
        const planned = entries.map((e, i) => plan(`p${i}`, addDays(today, e.offset), e.amount));
        const mk = (n: number) => (n > 0 ? [bought(n)] : []);
        const small = value(projectFood(rice, mk(stock), planned, today, addDays(today, span)));
        const large = value(projectFood(rice, mk(stock + extra), planned, today, addDays(today, span)));
        expect(large.toBuy.amount).toBeLessThanOrEqual(small.toBuy.amount);
      }),
      { seed: 20261102, numRuns: 300 },
    );
  });
});

describe("no phantom shortfall from floating point (audit B1)", () => {
  const kg: FoodStockSpec = { foodId: "rice", baseUnit: "kg" };
  const kgPlan = (id: string, amount: number): PlannedConsumption => ({ id, foodId: "rice", day: day("2026-10-28"), quantity: qty(amount, "kg") });

  it("0.3 kg at home covers 0.1 kg + 0.2 kg planned on the same day", () => {
    const stock: StockMovement = { id: "b1", foodId: "rice", day: day("2026-10-26"), kind: "purchase", quantity: qty(0.3, "kg") };
    const p = value(projectFood(kg, [stock], [kgPlan("p1", 0.1), kgPlan("p2", 0.2)], today, day("2026-10-30")));
    expect(p.toBuy.amount).toBe(0);
    expect(p.firstShortfall).toBeNull();
    expect(p.days[0]?.stockAfter.amount).toBe(0);
  });

  it("the stock itself shows nothing unaccounted after eating 0.1 kg + 0.2 kg of 0.3 kg", () => {
    const moves: StockMovement[] = [
      { id: "b1", foodId: "rice", day: day("2026-10-26"), kind: "purchase", quantity: qty(0.1, "kg") },
      { id: "b2", foodId: "rice", day: day("2026-10-26"), kind: "purchase", quantity: qty(0.2, "kg") },
      { id: "e1", foodId: "rice", day: day("2026-10-27"), kind: "consumption", quantity: qty(0.3, "kg") },
    ];
    expect(value(stockLevel(moves, kg))).toEqual({ available: qty(0, "kg"), unaccounted: qty(0, "kg") });
  });

  it("a real shortfall, however small in practice (1 g of 1 kg), is still reported", () => {
    const stock: StockMovement = { id: "b1", foodId: "rice", day: day("2026-10-26"), kind: "purchase", quantity: qty(0.999, "kg") };
    const p = value(projectFood(kg, [stock], [kgPlan("p1", 1)], today, day("2026-10-30")));
    expect(p.toBuy.amount).toBeCloseTo(0.001, 12);
  });
});
