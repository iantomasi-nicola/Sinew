import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import { consumptionMovement, reversalMovement, stockLevel, validateLedger, type FoodStockSpec, type StockMovement } from "./ledger";
import { createConversion, createQuantity, type Quantity, type Unit } from "./quantity";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const qty = (amount: number, unit: Unit): Quantity => value(createQuantity(amount, unit));
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const rice: FoodStockSpec = { foodId: "rice", baseUnit: "g" };
const buy = (id: string, d: string, amount: number, unit: Unit = "g"): StockMovement => ({ id, foodId: "rice", day: day(d), kind: "purchase", quantity: qty(amount, unit) });
const eat = (id: string, d: string, amount: number): StockMovement => consumptionMovement(id, "rice", day(d), qty(amount, "g"));

describe("stock is a fold over real movements", () => {
  it("buys 1 kg, eats 300 g and throws away 50 g: 650 g at home", () => {
    const m: StockMovement[] = [
      buy("b1", "2026-10-20", 1, "kg"),
      eat("c1", "2026-10-21", 300),
      { id: "w1", foodId: "rice", day: day("2026-10-22"), kind: "waste", quantity: qty(50, "g") },
    ];
    const level = value(stockLevel(m, rice));
    expect(level.available).toEqual(qty(650, "g"));
    expect(level.unaccounted).toEqual(qty(0, "g"));
  });

  it("a correction adds or removes, and other foods are ignored", () => {
    const m: StockMovement[] = [
      buy("b1", "2026-10-20", 500),
      { id: "k1", foodId: "rice", day: day("2026-10-21"), kind: "correction-add", quantity: qty(100, "g") },
      { id: "k2", foodId: "rice", day: day("2026-10-21"), kind: "correction-remove", quantity: qty(200, "g") },
      { id: "x", foodId: "pasta", day: day("2026-10-21"), kind: "purchase", quantity: qty(900, "g") },
    ];
    expect(value(stockLevel(m, rice)).available).toEqual(qty(400, "g"));
  });

  it("eating more than was bought leaves 0 at home and shows the gap, never a negative stock", () => {
    const level = value(stockLevel([buy("b1", "2026-10-20", 200), eat("c1", "2026-10-21", 500)], rice));
    expect(level.available).toEqual(qty(0, "g"));
    expect(level.unaccounted).toEqual(qty(300, "g"));
  });

  it("answers as of a past day: later movements do not count", () => {
    const m = [buy("b1", "2026-10-20", 1000), eat("c1", "2026-10-25", 400)];
    expect(value(stockLevel(m, rice, day("2026-10-24"))).available).toEqual(qty(1000, "g"));
    expect(value(stockLevel(m, rice, day("2026-10-25"))).available).toEqual(qty(600, "g"));
  });

  it("one food counted in grams can have both a piece and a pack conversion", () => {
    const eggs: FoodStockSpec = {
      foodId: "eggs",
      baseUnit: "g",
      conversions: [value(createConversion(qty(1, "piece"), qty(60, "g"))), value(createConversion(qty(1, "pack"), qty(360, "g")))],
    };
    const m: StockMovement[] = [
      { id: "b", foodId: "eggs", day: day("2026-10-20"), kind: "purchase", quantity: qty(2, "pack") },
      { id: "c", foodId: "eggs", day: day("2026-10-21"), kind: "consumption", quantity: qty(3, "piece") },
    ];
    expect(value(stockLevel(m, eggs)).available).toEqual(qty(540, "g"));
    expect(stockLevel(m, { ...eggs, conversions: [value(createConversion(qty(1, "piece"), qty(60, "g")))] })).toEqual({ ok: false, error: "incompatible-conversion" });
  });

  it("counts packs in pieces only with a declared conversion", () => {
    const eggs: FoodStockSpec = { foodId: "eggs", baseUnit: "piece", conversions: [value(createConversion(qty(1, "pack"), qty(6, "piece")))] };
    const m: StockMovement[] = [
      { id: "b", foodId: "eggs", day: day("2026-10-20"), kind: "purchase", quantity: qty(2, "pack") },
      { id: "c", foodId: "eggs", day: day("2026-10-21"), kind: "consumption", quantity: qty(3, "piece") },
    ];
    expect(value(stockLevel(m, eggs)).available).toEqual(qty(9, "piece"));
    expect(stockLevel(m, { foodId: "eggs", baseUnit: "piece" })).toEqual({ ok: false, error: "conversion-required" });
  });
});

describe("undo is a reversal movement, never an edit", () => {
  it("reversing a consumption gives the food back, from the day of the reversal", () => {
    const m = [buy("b1", "2026-10-20", 1000), eat("c1", "2026-10-21", 400), reversalMovement("r1", "rice", day("2026-10-23"), "c1")];
    expect(value(stockLevel(m, rice)).available).toEqual(qty(1000, "g"));
    expect(value(stockLevel(m, rice, day("2026-10-22"))).available).toEqual(qty(600, "g"));
  });

  it("two devices undoing the same purchase do not break the stock: it is undone once, from the earliest reversal", () => {
    const b = buy("b1", "2026-10-20", 1000);
    const twice = [b, reversalMovement("r-a", "rice", day("2026-10-22"), "b1"), reversalMovement("r-b", "rice", day("2026-10-23"), "b1")];
    expect(value(stockLevel(twice, rice)).available).toEqual(qty(0, "g"));
    expect(value(stockLevel(twice, rice, day("2026-10-21"))).available).toEqual(qty(1000, "g"));
    expect(value(stockLevel(twice, rice, day("2026-10-22"))).available).toEqual(qty(0, "g"));
    expect(stockLevel([...twice].reverse(), rice)).toEqual(stockLevel(twice, rice));
    expect(validateLedger(twice)).toEqual({ ok: false, error: "already-reversed" }); // still reported when authoring a new undo
  });

  it("rejects a broken ledger", () => {
    const b = buy("b1", "2026-10-20", 100);
    expect(validateLedger([b, b])).toEqual({ ok: false, error: "duplicate-id" });
    expect(validateLedger([reversalMovement("r", "rice", day("2026-10-21"), "nope")])).toEqual({ ok: false, error: "unknown-reversal" });
    const r = reversalMovement("r", "rice", day("2026-10-21"), "b1");
    expect(validateLedger([b, r, reversalMovement("r2", "rice", day("2026-10-22"), "r")])).toEqual({ ok: false, error: "reversal-of-reversal" });
    expect(validateLedger([b, r, reversalMovement("r2", "rice", day("2026-10-22"), "b1")])).toEqual({ ok: false, error: "already-reversed" });
    expect(validateLedger([buy("z", "2026-10-20", 0)])).toEqual({ ok: false, error: "empty-movement" });
    expect(stockLevel([b, b], rice)).toEqual({ ok: false, error: "duplicate-id" });
  });
});

describe("properties", () => {
  const movementArb = fc.array(
    fc.record({
      kind: fc.constantFrom("purchase", "consumption", "waste", "correction-add", "correction-remove"),
      amount: fc.integer({ min: 1, max: 2000 }),
      offset: fc.integer({ min: 0, max: 30 }),
    }),
    { maxLength: 40 },
  );
  const toLedger = (rows: { kind: string; amount: number; offset: number }[]): StockMovement[] =>
    rows.map((r, i) => ({
      id: `m${i}`,
      foodId: "rice",
      day: day(`2026-10-${String(1 + r.offset).padStart(2, "0")}`),
      kind: r.kind as "purchase",
      quantity: qty(r.amount, "g"),
    }));

  it("never negative; and what came in equals what is at home + what went out + what is unaccounted", () => {
    fc.assert(
      fc.property(movementArb, (rows) => {
        const m = toLedger(rows);
        const level = value(stockLevel(m, rice));
        const sum = (kinds: string[]) => m.filter((x) => kinds.includes(x.kind)).reduce((s, x) => s + (x.kind === "reversal" ? 0 : x.quantity.amount), 0);
        const inflow = sum(["purchase", "correction-add"]);
        const outflow = sum(["consumption", "waste", "correction-remove"]);
        expect(level.available.amount).toBeGreaterThanOrEqual(0);
        expect(level.unaccounted.amount).toBeGreaterThanOrEqual(0);
        expect(inflow + level.unaccounted.amount - outflow).toBe(level.available.amount);
      }),
      { seed: 20261030, numRuns: 300 },
    );
  });

  it("buying then undoing the purchase leaves stock exactly as before", () => {
    fc.assert(
      fc.property(movementArb, fc.integer({ min: 1, max: 5000 }), (rows, extra) => {
        const base = toLedger(rows);
        const before = value(stockLevel(base, rice));
        const withBuy = [...base, { id: "zz", foodId: "rice", day: day("2026-11-05"), kind: "purchase", quantity: qty(extra, "g") } as StockMovement, reversalMovement("zr", "rice", day("2026-11-05"), "zz")];
        expect(value(stockLevel(withBuy, rice))).toEqual(before);
      }),
      { seed: 20261031, numRuns: 200 },
    );
  });
});

describe("the order inside a day is the domain's, not the input's (audit M5)", () => {
  const at = (m: StockMovement, recordedAt: number): StockMovement => ({ ...m, recordedAt });

  it("a purchase and a consumption on the same day give the same stock in either order", () => {
    // Recorded before the field existed (no recordedAt): additions come first, then removals.
    const b = buy("zz-buy", "2026-10-01", 500);
    const e = eat("aa-eat", "2026-10-01", 100);
    const expected = { available: qty(400, "g"), unaccounted: qty(0, "g") };
    expect(value(stockLevel([e, b], rice))).toEqual(expected);
    expect(value(stockLevel([b, e], rice))).toEqual(expected);
  });

  it("with recordedAt, the moment of recording decides: the last count wins whatever the ids", () => {
    // Shelf count 250 at 09:00, then 60 at 18:00 (corrections relative to what was at home: -0 then -190).
    const morning = at({ id: "zz-1", foodId: "rice", day: day("2026-10-01"), kind: "correction-add", quantity: qty(250, "g") }, 1_000);
    const evening = at({ id: "aa-2", foodId: "rice", day: day("2026-10-01"), kind: "correction-remove", quantity: qty(190, "g") }, 2_000);
    expect(value(stockLevel([evening, morning], rice))).toEqual({ available: qty(60, "g"), unaccounted: qty(0, "g") });
    // A removal recorded BEFORE the addition is applied first: it finds nothing at home.
    const early = at(eat("aa-3", "2026-10-01", 100), 500);
    expect(value(stockLevel([morning, early], rice))).toEqual({ available: qty(250, "g"), unaccounted: qty(100, "g") });
  });

  it("property: any permutation of the movements gives the same stock", () => {
    const kinds = ["purchase", "consumption", "waste", "correction-add", "correction-remove"] as const;
    const rows = fc.uniqueArray(
      fc.record({
        id: fc.string({ minLength: 1, maxLength: 4 }),
        kind: fc.constantFrom(...kinds),
        amount: fc.integer({ min: 1, max: 900 }),
        offset: fc.integer({ min: 0, max: 2 }),
        recordedAt: fc.option(fc.integer({ min: 0, max: 5 }), { nil: undefined }),
      }),
      { selector: (r) => r.id, maxLength: 25 },
    );
    fc.assert(
      fc.property(rows.chain((list) => fc.tuple(fc.constant(list), fc.shuffledSubarray(list, { minLength: list.length, maxLength: list.length }))), ([list, shuffled]) => {
        const ledger = (l: typeof list): StockMovement[] =>
          l.map((r) => ({
            id: r.id,
            foodId: "rice",
            day: day(`2026-10-0${1 + r.offset}`),
            kind: r.kind,
            quantity: qty(r.amount, "g"),
            ...(r.recordedAt === undefined ? {} : { recordedAt: r.recordedAt }),
          }));
        expect(value(stockLevel(ledger(shuffled), rice))).toEqual(value(stockLevel(ledger(list), rice)));
      }),
      { seed: 20261101, numRuns: 400 },
    );
  });
});
