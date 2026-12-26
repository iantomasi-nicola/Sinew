import { createFood, stockLevel, type Food, type PlannedConsumption, type StockMovement } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { day, FOODS, ID, qty, uuid } from "../../test-support/kitchen";
import { parseEuro } from "../shopping/money-input";
import { movementForEntry, purchaseIdFor, reversalIdFor } from "./actions";
import { computeKitchen, currentPrices, openWishes, sanitizeLedger, stockSpec, todayOf } from "./kitchen";

const pasta = FOODS[0]!;
const TODAY = day("2026-11-02");
const move = (n: number, kind: "purchase" | "correction-add" | "correction-remove" | "waste", amount: number, on = "2026-11-02"): StockMovement => ({ id: uuid(n), foodId: ID.pasta, day: day(on), kind, quantity: qty(amount, "g") });
const undo = (n: number, reverses: string): StockMovement => ({ id: uuid(n), foodId: ID.pasta, day: TODAY, kind: "reversal", reverses });

describe("the ledger order inside one day", () => {
  it("gives the same stock whatever order the same movements are listed in", () => {
    // 100 g at home, then on the same day «+150 g» and «-190 g»: 100 + 150 - 190 = 60 g, worked out by hand.
    const start = move(1, "correction-add", 100, "2026-11-01");
    const add = move(2, "correction-add", 150);
    const remove = move(3, "correction-remove", 190);
    const spec = stockSpec(pasta);
    for (const listed of [[start, add, remove], [start, remove, add]]) {
      const level = stockLevel(listed, spec, TODAY);
      expect(level.ok && level.value.available.amount).toBe(60);
      expect(level.ok && level.value.unaccounted.amount).toBe(0);
    }
  });

  it("a sanitized ledger keeps the stock independent of the listing order", () => {
    const start = move(1, "correction-add", 100, "2026-11-01");
    const add = move(2, "correction-add", 150);
    const remove = move(3, "correction-remove", 190);
    for (const listed of [[start, add, remove], [remove, start, add], [remove, add, start]]) {
      const level = stockLevel(sanitizeLedger(listed).movements, stockSpec(pasta), TODAY);
      expect(level.ok && level.value.available.amount).toBe(60);
      expect(level.ok && level.value.unaccounted.amount).toBe(0);
    }
  });
});

describe("sanitizeLedger", () => {
  it("sets aside an undo whose target is missing or is itself an undo, and keeps the rest", () => {
    const buy = move(1, "purchase", 500);
    const fine = undo(2, buy.id);
    const orphan = undo(3, uuid(404));
    const ofUndo = undo(4, fine.id);
    const cleaned = sanitizeLedger([buy, fine, orphan, ofUndo]);
    expect(cleaned.movements.map((m) => m.id).sort()).toEqual([buy.id, fine.id].sort());
    expect(cleaned.problems).toEqual([
      { kind: "ledger", movementId: orphan.id, reason: "unknown-target" },
      { kind: "ledger", movementId: ofUndo.id, reason: "reversal-of-reversal" },
    ]);
  });
});

describe("shopping wishes", () => {
  const wish = (n: number, on: string, fulfilledBy?: string): PlannedConsumption => ({ id: uuid(n), foodId: ID.milk, day: day(on), quantity: qty(1, "l"), ...(fulfilledBy === undefined ? {} : { fulfilledBy }) });

  it("a wish from the past still counts today", () => {
    const [kept] = openWishes([wish(1, "2026-10-20")], [], TODAY);
    expect(kept?.day).toBe(TODAY);
    expect(openWishes([wish(2, "2026-11-05")], [], TODAY)[0]?.day).toBe("2026-11-05");
  });

  it("a purchase fulfils a wish, and undoing the purchase makes it count again", () => {
    const buy: StockMovement = { id: uuid(10), foodId: ID.milk, day: TODAY, kind: "purchase", quantity: qty(1, "l") };
    const fulfilled = wish(3, "2026-11-02", buy.id);
    expect(openWishes([fulfilled], [buy], TODAY)).toHaveLength(0);
    const undone: StockMovement = { id: uuid(11), foodId: ID.milk, day: TODAY, kind: "reversal", reverses: buy.id };
    expect(openWishes([fulfilled], [buy, undone], TODAY)).toHaveLength(1);
    // A wish whose purchase has not arrived yet (another device) stays fulfilled rather than being bought twice.
    expect(openWishes([fulfilled], [], TODAY)).toHaveLength(0);
  });
});

describe("prices and dates", () => {
  it("keeps the newest price of a food when two devices wrote one each", () => {
    const old = { id: uuid(1), foodId: ID.milk, price: { asOf: "2026-10-01" } };
    const recent = { id: uuid(2), foodId: ID.milk, price: { asOf: "2026-10-20" } };
    // Only `asOf` matters to the choice; the cast keeps the test about that rule alone.
    const chosen = currentPrices([recent, old] as unknown as Parameters<typeof currentPrices>[0]);
    expect((chosen.get(ID.milk) as unknown as { asOf: string }).asOf).toBe("2026-10-20");
  });

  it("takes the calendar day in the local time zone, at the edges of the day", () => {
    expect(todayOf(new Date(2026, 10, 2, 0, 0, 1).getTime())).toBe("2026-11-02");
    expect(todayOf(new Date(2026, 10, 2, 23, 59, 59).getTime())).toBe("2026-11-02");
    expect(todayOf(new Date(2027, 0, 1, 0, 30, 0).getTime())).toBe("2027-01-01");
  });
});

describe("what is typed", () => {
  it("reads a price in euro with a comma or a point, and nothing else", () => {
    expect(parseEuro("2,40")).toMatchObject({ minor: 240, currency: "EUR" });
    expect(parseEuro("2.4")).toMatchObject({ minor: 240 });
    expect(parseEuro(" 3 ")).toMatchObject({ minor: 300 });
    expect(parseEuro("0,05")).toMatchObject({ minor: 5 });
    expect(parseEuro("")).toBeNull();
    for (const bad of ["abc", "-1", "1,234", "1e3", "€2"]) expect(parseEuro(bad)).toBe("invalid");
  });

  it("turns «I counted» into the difference, a purchase into a purchase, and refuses to waste more than there is", () => {
    const at = (amount: number) => qty(amount, "g");
    const count = (typed: number, available: number) => movementForEntry("count", pasta, at(available), at(typed), uuid(1), TODAY);
    expect(count(250, 100)).toEqual({ ok: true, value: expect.objectContaining({ kind: "correction-add", quantity: at(150) }) });
    expect(count(60, 250)).toEqual({ ok: true, value: expect.objectContaining({ kind: "correction-remove", quantity: at(190) }) });
    expect(count(100, 100)).toEqual({ ok: true, value: null });
    expect(count(0, 100)).toEqual({ ok: true, value: expect.objectContaining({ kind: "correction-remove", quantity: at(100) }) });
    expect(movementForEntry("waste", pasta, at(100), at(101), uuid(2), TODAY)).toEqual({ ok: false, error: "exceeds-stock" });
    expect(movementForEntry("waste", pasta, at(100), at(100), uuid(2), TODAY)).toMatchObject({ ok: true, value: { kind: "waste" } });
    // 2 packs of 500 g are 1000 g; a unit without a declared size cannot be converted.
    expect(movementForEntry("bought", pasta, at(0), qty(2, "pack"), uuid(3), TODAY)).toMatchObject({ ok: true, value: { kind: "purchase", quantity: at(1000) } });
    expect(movementForEntry("bought", pasta, at(0), qty(2, "piece"), uuid(3), TODAY)).toEqual({ ok: false, error: "unit-needs-size" });
  });
});

describe("derived ids", () => {
  it("the same purchase or undo always has the same id, and different things have different ids", () => {
    expect(purchaseIdFor(ID.pasta, TODAY, 0)).toBe(purchaseIdFor(ID.pasta, TODAY, 0));
    expect(purchaseIdFor(ID.pasta, TODAY, 0)).not.toBe(purchaseIdFor(ID.pasta, TODAY, 1));
    expect(purchaseIdFor(ID.pasta, TODAY, 0)).not.toBe(purchaseIdFor(ID.sauce, TODAY, 0));
    expect(reversalIdFor(uuid(1))).toBe(reversalIdFor(uuid(1)));
    expect(reversalIdFor(uuid(1))).not.toBe(reversalIdFor(uuid(2)));
    expect(purchaseIdFor(ID.pasta, TODAY, 0)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe("computeKitchen on a big kitchen", () => {
  const big = (foods: number, reads: { foodId: number }) => {
    const list: Food[] = Array.from({ length: foods }, (_, n) => {
      const made = createFood({ id: uuid(10_000 + n), name: `Alimento ${String(n)}`, basis: "g", source: "user", per100: { kcal: 100, protein: 1, carbs: 1, fat: 1 } });
      if (!made.ok) throw new Error("bad food");
      return made.value;
    });
    // 400 purchases spread over the foods. `foodId` counts how many times the code looks at which food a movement belongs to.
    const movements = Array.from({ length: 400 }, (_, n) => {
      const id = uuid(20_000 + n);
      const foodId = uuid(10_000 + ((n * 7) % foods));
      return Object.defineProperties({ id, day: TODAY, kind: "purchase", quantity: qty(100 + n, "g") }, {
        foodId: { enumerable: true, get: () => { reads.foodId++; return foodId; } },
      }) as unknown as StockMovement;
    });
    return { foods: list, movements, plan: [], recipes: [], wishes: [], log: [], prices: [], extras: [], unreadable: [] };
  };

  it("reads the movements a fixed number of times, not once per food (3 000 foods x 400 movements)", () => {
    const reads = { foodId: 0 };
    const kitchen = computeKitchen(big(3000, reads), TODAY, 7);
    expect(kitchen.states).toHaveLength(3000);
    expect(kitchen.states.filter((s) => s.available.amount > 0)).toHaveLength(400);
    // Each movement is looked at a handful of times (check, split by food, undo days): never 3 000 x 3 times.
    expect(reads.foodId).toBeLessThan(400 * 12);
  });
});
