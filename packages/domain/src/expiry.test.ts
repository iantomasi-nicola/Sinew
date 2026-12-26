import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import { EXPIRING_SOON_DAYS, expiringLots, expiryStatus, stockLots, useFirst } from "./expiry";
import { consumptionMovement, reversalMovement, stockLevel, type FoodStockSpec, type StockMovement } from "./ledger";
import { createQuantity, type Quantity } from "./quantity";

const q = (amount: number): Quantity => {
  const r = createQuantity(amount, "g");
  if (!r.ok) throw new Error("q");
  return r.value;
};
const d = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const spec: FoodStockSpec = { foodId: "milk", baseUnit: "g" };
const buy = (id: string, day: string, amount: number, expiresOn?: string): StockMovement => ({
  id,
  foodId: "milk",
  day: d(day),
  kind: "purchase",
  quantity: q(amount),
  ...(expiresOn === undefined ? {} : { expiresOn: d(expiresOn) }),
});
const eat = (id: string, day: string, amount: number): StockMovement => consumptionMovement(id, "milk", d(day), q(amount));
const lotsOf = (m: StockMovement[], asOf?: string) => {
  const r = stockLots(m, spec, asOf === undefined ? undefined : d(asOf));
  if (!r.ok) throw new Error(String(r.error));
  return r.value;
};

describe("lots with FEFO", () => {
  const ledger = [buy("a", "2026-12-01", 500, "2026-12-20"), buy("b", "2026-12-02", 500, "2026-12-10"), buy("c", "2026-12-03", 300)];

  it("takes from the lot that expires first, whatever it was bought", () => {
    const lots = lotsOf([...ledger, eat("e1", "2026-12-04", 600)]);
    // b (expires 10th) goes first: 500 g, then 100 g of a (20th); c has no date and is untouched.
    expect(lots.map((l) => [l.id, l.remaining.amount])).toEqual([
      ["a", 400],
      ["c", 300],
    ]);
  });

  it("an undated lot is eaten after every dated one", () => {
    const lots = lotsOf([...ledger, eat("e1", "2026-12-04", 1_000), eat("e2", "2026-12-05", 100)]);
    expect(lots.map((l) => [l.id, l.remaining.amount])).toEqual([["c", 200]]);
  });

  it("the result does not depend on the input order", () => {
    const m = [...ledger, eat("e1", "2026-12-04", 600)];
    expect(lotsOf([...m].reverse())).toEqual(lotsOf(m));
  });

  it("an undone consumption gives the lot back; as-of a day before, the lot was whole", () => {
    const m = [...ledger, eat("e1", "2026-12-04", 600), reversalMovement("r1", "milk", d("2026-12-06"), "e1")];
    expect(lotsOf(m).map((l) => l.remaining.amount)).toEqual([500, 500, 300]);
    expect(lotsOf([...ledger, eat("e1", "2026-12-04", 600)], "2026-12-03").map((l) => l.remaining.amount)).toEqual([500, 500, 300]);
  });

  it("eating more than at home leaves no lot (the stock reports the rest as unaccounted)", () => {
    expect(lotsOf([...ledger, eat("e1", "2026-12-04", 5_000)])).toEqual([]);
  });

  it("independent check: the lots always add up to the stock, on many scrambled ledgers", () => {
    let seed = 7;
    const next = (): number => (seed = (seed * 48271) % 2147483647);
    const rnd = (): number => next() / 2147483647;
    const int = (n: number): number => next() % n;
    for (let run = 0; run < 200; run += 1) {
      const m: StockMovement[] = [];
      for (let i = 0; i < 12; i += 1) {
        const day = `2026-12-${String(1 + int(20)).padStart(2, "0")}`;
        const amount = 1 + int(400);
        m.push(
          rnd() < 0.5
            ? buy(`m${String(i)}`, day, amount, rnd() < 0.7 ? `2026-12-${String(5 + int(25)).padStart(2, "0")}` : undefined)
            : eat(`m${String(i)}`, day, amount),
        );
      }
      const level = stockLevel(m, spec);
      if (!level.ok) throw new Error("level");
      const total = lotsOf(m).reduce((sum, l) => sum + l.remaining.amount, 0);
      expect(total).toBeCloseTo(level.value.available.amount, 6);
    }
  });
});

describe("expiry status and «use first»", () => {
  const today = d("2026-12-10");
  it("states: none, ok, soon (today included), expired", () => {
    expect(expiryStatus(null, today)).toEqual({
      state: "none",
      daysLeft: null,
    });
    expect(expiryStatus(d("2026-12-09"), today)).toEqual({
      state: "expired",
      daysLeft: -1,
    });
    expect(expiryStatus(d("2026-12-10"), today)).toEqual({
      state: "soon",
      daysLeft: 0,
    });
    expect(expiryStatus(d("2026-12-12"), today).state).toBe("soon");
    expect(expiryStatus(d(`2026-12-${String(10 + EXPIRING_SOON_DAYS)}`), today).state).toBe("ok");
  });

  it("lists the urgent lots most urgent first, and sums them per food", () => {
    const lots = lotsOf([
      buy("a", "2026-12-01", 200, "2026-12-11"),
      buy("b", "2026-12-01", 300, "2026-12-09"),
      buy("c", "2026-12-01", 900, "2026-12-30"),
      buy("n", "2026-12-01", 50),
    ]);
    expect(expiringLots(lots, today).map((l) => l.id)).toEqual(["b", "a"]);
    const advice = useFirst(lots, today);
    expect(advice).toEqual([
      {
        foodId: "milk",
        quantity: q(500),
        earliest: "2026-12-09",
        state: "expired",
      },
    ]);
  });
});
