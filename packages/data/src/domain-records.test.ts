import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  createFood,
  createMoney,
  createQuantity,
  fromDayNumber,
  type Food,
  type PlannedConsumption,
  type StockMovement,
  type Unit,
} from "@sinew/domain";
import { ingestRemote } from "./ingest";
import {
  DOMAIN_COLLECTION_SCHEMAS,
  foodFromData,
  foodToData,
  movementFromData,
  movementToData,
  plannedFromData,
  planItemFromData,
  planItemToData,
  plannedToData,
  recipeFromData,
  recipeToData,
} from "./domain-records";
import { createMemoryStore } from "./memory-store";
import { validateRecord } from "./record";
import { makeContext, stamp, uuid } from "./test-support/fixtures";

const RUNS = { numRuns: 300 };
const UNITS: readonly Unit[] = ["g", "kg", "ml", "l", "piece", "pack"];

// ---------------------------------------------------------------- generators (synthetic data only)

const nonNegative = (max: number) => fc.double({ min: 0, max, noNaN: true, noDefaultInfinity: true }).map((x) => (x === 0 ? 0 : x));
const positive = fc.double({ min: 0.001, max: 1e6, noNaN: true, noDefaultInfinity: true });
const nutrient = (max: number) => fc.option(nonNegative(max), { nil: null });

const quantityArb = fc
  .tuple(nonNegative(1e6), fc.constantFrom(...UNITS))
  .map(([amount, unit]) => {
    const made = createQuantity(amount, unit);
    if (!made.ok) throw new Error(made.error);
    return made.value;
  });

const positiveQuantityArb = fc
  .tuple(positive, fc.constantFrom(...UNITS))
  .map(([amount, unit]) => {
    const made = createQuantity(amount, unit);
    if (!made.ok) throw new Error(made.error);
    return made.value;
  });

const dayArb = fc.integer({ min: -700_000, max: 800_000 }).map(fromDayNumber);

const foodArb: fc.Arbitrary<Food> = fc
  .record({
    id: fc.uuid(),
    name: fc.string({ minLength: 1, maxLength: 60 }).filter((s) => s.trim() !== ""),
    brand: fc.option(fc.string({ minLength: 1, maxLength: 30 }).filter((s) => s.trim() !== ""), { nil: null }),
    basis: fc.constantFrom("g" as const, "ml" as const),
    kcal: nutrient(900),
    protein: nutrient(33),
    carbs: nutrient(33),
    fat: nutrient(33),
    fibre: nutrient(100),
    sugars: nutrient(100),
    saturated: nutrient(100),
    salt: nutrient(100),
    barcode: fc.option(fc.oneof(fc.stringMatching(/^[0-9]{8}$/), fc.stringMatching(/^[0-9]{13}$/)), { nil: null }),
    source: fc.constantFrom("user" as const, "open-food-facts" as const, "label" as const, "ai-estimate" as const),
    confirmed: fc.boolean(),
    pieceAmount: fc.option(positive, { nil: null }),
    packAmount: fc.option(positive, { nil: null }),
    big: fc.boolean(),
    grade: fc.option(fc.constantFrom("a" as const, "b" as const, "c" as const, "d" as const, "e" as const), { nil: null }),
    photo: fc.option(
      fc.oneof(
        fc.record({ source: fc.constant("open-food-facts" as const), url: fc.stringMatching(/^[a-z0-9/._-]{1,80}$/).map((p) => `https://images.openfoodfacts.org/${p}`), largeUrl: fc.option(fc.stringMatching(/^[a-z0-9/._-]{1,80}$/).map((p) => `https://static.openfoodfacts.org/${p}`), { nil: null }) }),
        fc.record({ source: fc.constant("own" as const), path: fc.array(fc.stringMatching(/^[A-Za-z0-9_-]{1,12}$/), { minLength: 1, maxLength: 4 }).map((a) => a.join("/")), bytes: fc.integer({ min: 1, max: 262_144 }), updatedAt: fc.integer({ min: 0, max: 4_000_000_000_000 }) }),
      ),
      { nil: null },
    ),
  })
  .map((r) => {
    const unit = (big: boolean): Unit => (r.basis === "g" ? (big ? "kg" : "g") : big ? "l" : "ml");
    const size = (amount: number | null) => {
      if (amount === null) return null;
      const made = createQuantity(amount, unit(r.big));
      return made.ok ? made.value : null;
    };
    const made = createFood({
      id: r.id,
      name: r.name,
      brand: r.brand,
      basis: r.basis,
      per100: { kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat, fibre: r.fibre, sugars: r.sugars, saturated: r.saturated, salt: r.salt },
      barcode: r.barcode,
      source: r.source,
      confirmed: r.confirmed,
      pieceSize: size(r.pieceAmount),
      packSize: size(r.packAmount),
      // an Open Food Facts letter is tied to the values it was read with; a typed one to the values at that moment
      ...(r.grade === null ? {} : { nutriScore: { grade: r.grade, source: "open-food-facts" as const, readFrom: { basis: r.basis, per100: { kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat } } } }),
      photo: r.photo,
    });
    if (!made.ok) throw new Error(`generator produced an invalid food: ${made.error}`);
    return made.value;
  });

const moneyArb = fc
  .tuple(fc.integer({ min: 0, max: 100_000_000 }), fc.constantFrom("EUR" as const, "USD" as const, "GBP" as const, "CHF" as const))
  .map(([minor, currency]) => {
    const made = createMoney(minor, currency);
    if (!made.ok) throw new Error(made.error);
    return made.value;
  });

const movementArb: fc.Arbitrary<StockMovement> = fc.oneof(
  fc
    .record({
      id: fc.uuid(),
      foodId: fc.uuid(),
      day: dayArb,
      kind: fc.constantFrom("purchase" as const, "consumption" as const, "correction-add" as const, "correction-remove" as const, "waste" as const),
      quantity: positiveQuantityArb,
      paid: fc.option(moneyArb, { nil: undefined }),
    })
    .map(({ paid, ...rest }): StockMovement => (paid === undefined ? rest : { ...rest, paid })),
  fc
    .tuple(fc.uuid(), fc.uuid(), dayArb, fc.uuid())
    .filter(([id, , , reverses]) => id !== reverses)
    .map(([id, foodId, day, reverses]): StockMovement => ({ id, foodId, day, kind: "reversal", reverses })),
);

const plannedArb: fc.Arbitrary<PlannedConsumption> = fc
  .record({
    id: fc.uuid(),
    foodId: fc.uuid(),
    day: dayArb,
    quantity: quantityArb,
    fulfilledBy: fc.option(fc.uuid(), { nil: undefined }),
  })
  .map(({ fulfilledBy, ...rest }): PlannedConsumption => (fulfilledBy === undefined ? rest : { ...rest, fulfilledBy }));

/** What the network or a backup does to a value: text and back. */
const viaWire = (value: unknown): unknown => JSON.parse(JSON.stringify(value)) as unknown;

// ---------------------------------------------------------------- fixtures

const FOOD_ID = uuid(0xa1);
const OTHER_ID = uuid(0xb2);

function validFoodData(): Record<string, unknown> {
  return {
    id: FOOD_ID,
    name: "Rice",
    brand: null,
    basis: "g",
    per100: { kcal: 360, protein: 7, carbs: 79, fat: 0.6, fibre: null, sugars: null, saturated: null, salt: null },
    barcode: null,
    source: "user",
    confirmed: true,
    pieceSize: null,
    packSize: { amount: 1, unit: "kg" },
  };
}

function validMovementData(): Record<string, unknown> {
  return { id: FOOD_ID, foodId: OTHER_ID, day: "2026-03-01", kind: "purchase", quantity: { amount: 500, unit: "g" }, paid: { minor: 199, currency: "EUR" } };
}

function validPlannedData(): Record<string, unknown> {
  return { id: FOOD_ID, foodId: OTHER_ID, day: "2026-03-01", quantity: { amount: 80, unit: "g" } };
}

function expectOneLine(result: { readonly ok: boolean; readonly error?: string }): void {
  expect(result.ok).toBe(false);
  expect(typeof result.error).toBe("string");
  expect(result.error).not.toBe("");
  expect(result.error).not.toContain("\n");
}

// ---------------------------------------------------------------- round trips

describe("round trip through the domain factories", () => {
  it("foods: fromData(toData(x)) equals x, also after a trip through JSON text", () => {
    fc.assert(
      fc.property(foodArb, (food) => {
        expect(foodFromData(foodToData(food))).toEqual({ ok: true, value: food });
        expect(foodFromData(viaWire(foodToData(food)))).toEqual({ ok: true, value: food });
      }),
      RUNS,
    );
  });

  it("stock movements, every kind including reversals: fromData(toData(x)) equals x", () => {
    fc.assert(
      fc.property(movementArb, (movement) => {
        expect(movementFromData(movementToData(movement))).toEqual({ ok: true, value: movement });
        expect(movementFromData(viaWire(movementToData(movement)))).toEqual({ ok: true, value: movement });
      }),
      RUNS,
    );
  });

  it("a lot expiry survives the round trip on an addition and is refused on a removal or a bad day", () => {
    const base = { id: "6f2b8c1e-4a7d-4d39-9b52-1e0a3c7d9f84", foodId: "6f2b8c1e-4a7d-4d39-9b52-1e0a3c7d9f85", day: "2026-12-01", kind: "purchase", quantity: { amount: 500, unit: "g" }, expiresOn: "2026-12-20" };
    const read = movementFromData(base);
    expect(read.ok && read.value.kind === "purchase" ? read.value.expiresOn : null).toBe("2026-12-20");
    if (read.ok) expect(movementFromData(viaWire(movementToData(read.value)))).toEqual(read);
    expect(movementFromData({ ...base, kind: "consumption" }).ok).toBe(false);
    expect(movementFromData({ ...base, expiresOn: "2026-02-31" }).ok).toBe(false);
  });

  it("planned consumption, with and without fulfilledBy: fromData(toData(x)) equals x", () => {
    fc.assert(
      fc.property(plannedArb, (planned) => {
        expect(plannedFromData(plannedToData(planned))).toEqual({ ok: true, value: planned });
        expect(plannedFromData(viaWire(plannedToData(planned)))).toEqual({ ok: true, value: planned });
      }),
      RUNS,
    );
  });

  it("every generated value passes the collection schema that validateRecord uses", () => {
    const check = (collection: string, data: unknown): boolean =>
      validateRecord({ collection, id: (data as { readonly id: string }).id, data, hlc: stamp(100), deleted: false }, DOMAIN_COLLECTION_SCHEMAS).ok;
    fc.assert(
      fc.property(foodArb, movementArb, plannedArb, (food, movement, planned) => {
        expect(check("foods", foodToData(food))).toBe(true);
        expect(check("stock_movements", movementToData(movement))).toBe(true);
        expect(check("planned_consumption", plannedToData(planned))).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("null stays null, 0 stays 0: unknown nutrients are not zero after the round trip", () => {
    const made = createFood({ id: FOOD_ID, name: "Mystery bar", basis: "g", per100: { kcal: 400, protein: 0, salt: null }, source: "label" });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    const data = viaWire(foodToData(made.value)) as { per100: Record<string, number | null> };
    expect(data.per100["protein"]).toBe(0);
    expect(data.per100["salt"]).toBeNull();
    expect(data.per100["fibre"]).toBeNull();
    const back = foodFromData(data);
    expect(back.ok && back.value.per100.protein).toBe(0);
    expect(back.ok && back.value.per100.salt).toBeNull();
    expect(back.ok && back.value.per100.fibre).toBeNull();
  });

  it("a nutrient left out of the JSON reads as unknown, never as zero", () => {
    const data = validFoodData();
    data["per100"] = { kcal: 100 };
    const back = foodFromData(data);
    expect(back.ok && back.value.per100.protein).toBeNull();
    expect(back.ok && back.value.per100.kcal).toBe(100);
  });
});

// ---------------------------------------------------------------- newer versions

describe("fields from a newer app version", () => {
  it("are ignored on read, at every level, and never invented on write", () => {
    const food = foodFromData(validFoodData());
    const movement = movementFromData(validMovementData());
    const planned = plannedFromData(validPlannedData());
    if (!food.ok || !movement.ok || !planned.ok) throw new Error("fixtures must be valid");

    const richFood = { ...validFoodData(), glycemicIndex: 55, packSize: { amount: 1, unit: "kg", note: "x" }, per100: { ...(validFoodData()["per100"] as object), iron: 3 } };
    const richMovement = { ...validMovementData(), note: "market", quantity: { amount: 500, unit: "g", lot: "A1" }, paid: { minor: 199, currency: "EUR", vat: 4 } };
    const richPlanned = { ...validPlannedData(), mealSlot: "lunch" };

    expect(foodFromData(richFood)).toEqual(food);
    expect(movementFromData(richMovement)).toEqual(movement);
    expect(plannedFromData(richPlanned)).toEqual(planned);
    expect(JSON.stringify(foodToData(food.value))).not.toContain("glycemicIndex");
    expect(JSON.stringify(foodToData(food.value))).not.toContain("iron");
    expect(JSON.stringify(movementToData(movement.value))).not.toContain("note");
    expect(JSON.stringify(plannedToData(planned.value))).not.toContain("mealSlot");
  });

  it("also pass the collection schemas", () => {
    const row = (collection: string, data: Record<string, unknown>) => ({ collection, id: String(data["id"]), data, hlc: stamp(100), deleted: false });
    expect(validateRecord(row("foods", { ...validFoodData(), extra: 1 }), DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(row("stock_movements", { ...validMovementData(), extra: 1 }), DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(row("planned_consumption", { ...validPlannedData(), extra: 1 }), DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
  });
});

// ---------------------------------------------------------------- hostile input

type Reader = (data: unknown) => { readonly ok: boolean; readonly error?: string };
const readers: readonly (readonly [string, Reader, () => Record<string, unknown>])[] = [
  ["foods", foodFromData, validFoodData],
  ["stock_movements", movementFromData, validMovementData],
  ["planned_consumption", plannedFromData, validPlannedData],
];

describe.each(readers)("%s: hostile or malformed data is an error, never a throw", (_name, read, valid) => {
  it("accepts the valid fixture (so the failures below are about the change)", () => {
    expect(read(valid()).ok).toBe(true);
  });

  it.each([null, undefined, 0, 1, "text", true, [], [valid()], {}])("rejects %j as the whole value", (input) => {
    expectOneLine(read(input));
  });

  it("rejects uppercase and malformed uuids, and null ids", () => {
    for (const field of ["id", "foodId"].filter((f) => f in valid())) {
      expectOneLine(read({ ...valid(), [field]: FOOD_ID.toUpperCase() }));
      expectOneLine(read({ ...valid(), [field]: "not-a-uuid" }));
      expectOneLine(read({ ...valid(), [field]: null }));
      expectOneLine(read({ ...valid(), [field]: undefined }));
    }
  });

  it("never throws on arbitrary values", () => {
    fc.assert(
      fc.property(fc.anything(), (input) => {
        const result = read(input);
        expect(typeof result.ok).toBe("boolean");
      }),
      { numRuns: 500 },
    );
  });

  it("never throws on JSON values with the right keys and the wrong content", () => {
    const keys = Object.keys(valid());
    fc.assert(
      fc.property(fc.dictionary(fc.constantFrom(...keys), fc.jsonValue()), (input) => {
        expect(typeof read(input).ok).toBe("boolean");
      }),
      { numRuns: 500 },
    );
  });
});

describe("quantities and days (movements and plan)", () => {
  const withQuantity = (quantity: unknown) => ({ ...validMovementData(), quantity });
  const plannedWith = (quantity: unknown) => ({ ...validPlannedData(), quantity });

  it.each([
    ["negative amount", { amount: -1, unit: "g" }],
    ["NaN", { amount: Number.NaN, unit: "g" }],
    ["Infinity", { amount: Number.POSITIVE_INFINITY, unit: "g" }],
    ["unknown unit", { amount: 1, unit: "stone" }],
    ["prototype key as unit", { amount: 1, unit: "constructor" }],
    ["numeric unit", { amount: 1, unit: 3 }],
    ["amount as text", { amount: "5", unit: "g" }],
    ["null instead of an object", null],
    ["missing unit", { amount: 1 }],
  ])("rejects a quantity with %s", (_label, quantity) => {
    expectOneLine(movementFromData(withQuantity(quantity)));
    expectOneLine(plannedFromData(plannedWith(quantity)));
  });

  it("rejects an empty (zero) stock movement, but a zero plan is allowed", () => {
    expectOneLine(movementFromData(withQuantity({ amount: 0, unit: "g" })));
    expect(plannedFromData(plannedWith({ amount: 0, unit: "g" })).ok).toBe(true);
  });

  it.each(["2026-02-30", "2026-13-01", "2026-00-10", "2025-02-29", "2026-2-3", "20260301", "2026-03-01T00:00:00Z", "", " 2026-03-01"])("rejects the day %j", (day) => {
    expectOneLine(movementFromData({ ...validMovementData(), day }));
    expectOneLine(plannedFromData({ ...validPlannedData(), day }));
  });

  it("accepts a real leap day", () => {
    expect(movementFromData({ ...validMovementData(), day: "2028-02-29" }).ok).toBe(true);
  });

  it("rejects a non-string day", () => {
    expectOneLine(movementFromData({ ...validMovementData(), day: 20260301 }));
    expectOneLine(plannedFromData({ ...validPlannedData(), day: null }));
  });
});

describe("stock movements: kinds, money and reversals", () => {
  it("rejects an unknown kind", () => {
    expectOneLine(movementFromData({ ...validMovementData(), kind: "gift" }));
    expectOneLine(movementFromData({ ...validMovementData(), kind: undefined }));
  });

  it.each([
    ["negative minor units", { minor: -1, currency: "EUR" }],
    ["fractional minor units", { minor: 1.5, currency: "EUR" }],
    ["NaN", { minor: Number.NaN, currency: "EUR" }],
    ["unknown currency", { minor: 100, currency: "XXX" }],
    ["lowercase currency", { minor: 100, currency: "eur" }],
    ["null instead of an object", null],
  ])("rejects paid with %s", (_label, paid) => {
    expectOneLine(movementFromData({ ...validMovementData(), paid }));
  });

  it("paid is optional and is not invented", () => {
    const withoutPaid = { ...validMovementData(), paid: undefined };
    const read = movementFromData(withoutPaid);
    expect(read.ok).toBe(true);
    expect(read.ok && "paid" in read.value).toBe(false);
  });

  it("a reversal needs a valid target and cannot reverse itself", () => {
    const reversal = { id: uuid(5), foodId: OTHER_ID, day: "2026-03-02", kind: "reversal", reverses: uuid(0xc6) };
    expect(movementFromData(reversal).ok).toBe(true);
    expectOneLine(movementFromData({ ...reversal, reverses: undefined }));
    expectOneLine(movementFromData({ ...reversal, reverses: null }));
    expectOneLine(movementFromData({ ...reversal, reverses: uuid(0xc6).toUpperCase() }));
    expectOneLine(movementFromData({ ...reversal, reverses: reversal.id }));
  });

  it("a non-reversal without quantity is an error", () => {
    const rest = { ...validMovementData(), quantity: undefined };
    expectOneLine(movementFromData(rest));
  });
});

describe("planned consumption: fulfilledBy", () => {
  it("is optional, must be a lowercase uuid when present", () => {
    expect(plannedFromData({ ...validPlannedData(), fulfilledBy: uuid(0xd7) }).ok).toBe(true);
    expectOneLine(plannedFromData({ ...validPlannedData(), fulfilledBy: uuid(0xd7).toUpperCase() }));
    expectOneLine(plannedFromData({ ...validPlannedData(), fulfilledBy: 5 }));
  });
});

describe("foods: factory rules reach the reader", () => {
  it.each([
    ["negative kcal", (d: Record<string, unknown>) => ({ ...d, per100: { kcal: -1 } })],
    ["NaN nutrient", (d: Record<string, unknown>) => ({ ...d, per100: { kcal: Number.NaN } })],
    ["Infinite nutrient", (d: Record<string, unknown>) => ({ ...d, per100: { kcal: Number.POSITIVE_INFINITY } })],
    ["nutrient as text", (d: Record<string, unknown>) => ({ ...d, per100: { kcal: "100" } })],
    ["per100 null", (d: Record<string, unknown>) => ({ ...d, per100: null })],
    ["per100 missing", (d: Record<string, unknown>) => ({ ...d, per100: undefined })],
    ["macros above 100 g", (d: Record<string, unknown>) => ({ ...d, per100: { protein: 60, carbs: 60 } })],
    ["more than 900 kcal", (d: Record<string, unknown>) => ({ ...d, per100: { kcal: 901 } })],
    ["empty name", (d: Record<string, unknown>) => ({ ...d, name: "   " })],
    ["name as number", (d: Record<string, unknown>) => ({ ...d, name: 7 })],
    ["unknown basis", (d: Record<string, unknown>) => ({ ...d, basis: "oz" })],
    ["unknown source", (d: Record<string, unknown>) => ({ ...d, source: "rumour" })],
    ["bad barcode", (d: Record<string, unknown>) => ({ ...d, barcode: "123" })],
    ["pack size with the wrong dimension", (d: Record<string, unknown>) => ({ ...d, packSize: { amount: 1, unit: "l" } })],
    ["pack size of zero", (d: Record<string, unknown>) => ({ ...d, packSize: { amount: 0, unit: "g" } })],
    ["unknown unit in piece size", (d: Record<string, unknown>) => ({ ...d, pieceSize: { amount: 1, unit: "stone" } })],
    ["negative piece size", (d: Record<string, unknown>) => ({ ...d, pieceSize: { amount: -5, unit: "g" } })],
    ["pack size as a bare number", (d: Record<string, unknown>) => ({ ...d, packSize: 1000 })],
    ["confirmed as text", (d: Record<string, unknown>) => ({ ...d, confirmed: "yes" })],
  ])("rejects %s", (_label, mutate) => {
    expectOneLine(foodFromData(mutate(validFoodData())));
  });

  it("accepts a food without optional fields (confirmed defaults like the factory)", () => {
    const read = foodFromData({ id: FOOD_ID, name: "Salt", basis: "g", per100: {}, source: "ai-estimate" });
    expect(read.ok && read.value.confirmed).toBe(false);
    expect(read.ok && read.value.brand).toBeNull();
    expect(read.ok && read.value.pieceSize).toBeNull();
  });
});

// ---------------------------------------------------------------- integration with the data layer

describe("integration with validateRecord and ingestRemote", () => {
  // The key and data.id agree (audit M4): the row takes its key from the data.
  const foodRow = (id: string, data: object | null, deleted = false) => ({ collection: "foods", id, data: data === null ? null : { ...data, id }, hlc: stamp(100), deleted });

  it("validateRecord refuses a foods record with per100.kcal = -1 and says why", () => {
    const bad = { ...validFoodData(), per100: { kcal: -1 } };
    const result = validateRecord(foodRow(uuid(10), bad), DOMAIN_COLLECTION_SCHEMAS);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.startsWith("data:")).toBe(true);
    expect(result.error).toContain("invalid-nutrient");
    expect(result.error).not.toContain("\n");
  });

  it("ingestRemote quarantines that record with its original payload and applies the valid ones", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store, { schemas: DOMAIN_COLLECTION_SCHEMAS });
    const bad = foodRow(uuid(10), { ...validFoodData(), per100: { kcal: -1 } });
    const good = foodRow(uuid(11), validFoodData());
    const movement = { collection: "stock_movements", id: uuid(12), data: { ...validMovementData(), id: uuid(12) }, hlc: stamp(100), deleted: false };
    const badMovement = { collection: "stock_movements", id: uuid(13), data: { ...validMovementData(), id: uuid(13), day: "2026-02-30" }, hlc: stamp(100), deleted: false };

    const summary = await ingestRemote(ctx, [bad, good, movement, badMovement], 4);
    expect(summary).toEqual({ ok: true, value: { applied: 2, ignored: 0, quarantined: 2 } });
    expect((await store.list("foods")).map((r) => r.id)).toEqual([uuid(11)]);

    const entries = await store.listQuarantine();
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ source: "remote", code: "invalid-record", payload: bad });
    expect(entries[0]?.reason).toContain("invalid-nutrient");
    expect(entries[1]?.reason).toContain("day");
  });

  it("a tombstone (data null) is not judged by the schema, and unknown collections are left alone", () => {
    expect(validateRecord(foodRow(uuid(14), null, true), DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord({ collection: "weights", id: uuid(15), data: { kg: 70 }, hlc: stamp(100), deleted: false }, DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
  });

  it("the collection names are the ones RecordSchema accepts", () => {
    expect(Object.keys(DOMAIN_COLLECTION_SCHEMAS).sort()).toEqual(["foods", "plan_items", "planned_consumption", "recipes", "stock_movements"]);
  });
});

describe("food aisle through the bridge", () => {
  it("is written only when set, survives the round trip with who set it, and a bad value is refused", () => {
    const base = { id: uuid(40), name: "Chicken", basis: "g" as const, per100: { kcal: 110 }, source: "user" as const };
    const plain = createFood(base);
    const withAisle = createFood({ ...base, aisle: "meat", aisleBy: "ai", description: "free range, skinless" });
    if (!plain.ok || !withAisle.ok) throw new Error("food");
    expect(Object.keys(foodToData(plain.value) as object)).not.toContain("aisle");
    expect(Object.keys(foodToData(plain.value) as object)).not.toContain("description");
    expect(foodFromData(JSON.parse(JSON.stringify(foodToData(withAisle.value))))).toEqual({ ok: true, value: withAisle.value });
    expect(foodFromData({ ...(foodToData(withAisle.value) as object), aisle: "garage" }).ok).toBe(false);
  });
});

describe("stock movements carry the moment they were recorded (audit M5)", () => {
  it("recordedAt survives a round trip, on movements and on undos", () => {
    const purchase = { ...validMovementData(), recordedAt: 1_761_640_000_000 };
    const read = movementFromData(purchase);
    expect(read.ok && read.value.recordedAt).toBe(1_761_640_000_000);
    expect(read.ok && movementToData(read.value)).toEqual(purchase);
    const undo = { id: uuid(5), foodId: OTHER_ID, day: "2026-03-02", kind: "reversal", reverses: uuid(0xc6), recordedAt: 7 };
    const readUndo = movementFromData(undo);
    expect(readUndo.ok && movementToData(readUndo.value)).toEqual(undo);
  });

  it("old data without recordedAt stays valid and is written back without it", () => {
    const read = movementFromData(validMovementData());
    expect(read.ok && "recordedAt" in read.value).toBe(false);
    expect(read.ok && movementToData(read.value)).toEqual(validMovementData());
  });

  it("refuses a recordedAt that is not a non-negative whole number of ms", () => {
    for (const bad of [-1, 1.5, "2026-10-01", Number.MAX_SAFE_INTEGER + 2]) expect(movementFromData({ ...validMovementData(), recordedAt: bad }).ok).toBe(false);
  });
});

// ---------------------------------------------------------------- Nutri-Score and photo of a food

describe("foods: meal role and portion range (SNW-601)", () => {
  it("a food saved before the fields reads with neither, and is written back without them (old backups and synced records unchanged)", () => {
    const old = foodFromData(validFoodData());
    if (!old.ok) throw new Error(old.error);
    expect(old.value.role).toBeNull();
    expect(old.value.portion).toBeNull();
    const written = foodToData(old.value) as Record<string, unknown>;
    expect("role" in written).toBe(false);
    expect("portion" in written).toBe(false);
    expect(foodFromData({ ...validFoodData(), role: null, portion: null }).ok).toBe(true);
  });

  it("round-trips a role and a range through the wire", () => {
    const read = foodFromData({ ...validFoodData(), role: "C", portion: { min: { amount: 40, unit: "g" }, max: { amount: 120, unit: "g" } } });
    if (!read.ok) throw new Error(read.error);
    expect(read.value.role).toBe("C");
    expect(read.value.portion?.max.amount).toBe(120);
    expect(foodFromData(JSON.parse(JSON.stringify(foodToData(read.value))))).toEqual({ ok: true, value: read.value });
  });

  it("refuses an unknown role or a range the domain refuses, in one line", () => {
    expect(foodFromData({ ...validFoodData(), role: "X" }).ok).toBe(false);
    const inverted = foodFromData({ ...validFoodData(), portion: { min: { amount: 200, unit: "g" }, max: { amount: 100, unit: "g" } } });
    expect(inverted).toEqual({ ok: false, error: "food: invalid-portion" });
    expect(foodFromData({ ...validFoodData(), portion: { min: { amount: 1, unit: "spoon" }, max: { amount: 2, unit: "spoon" } } })).toEqual({ ok: false, error: "portion.min: invalid-unit" });
  });
});

describe("recipes: meal role and servings range (SNW-980)", () => {
  const base = { id: "00000000-0000-4000-8000-000000000001", name: "Bowl", servings: 2, ingredients: [{ foodId: "00000000-0000-4000-8000-000000000002", quantity: { amount: 100, unit: "g" } }] };

  it("a recipe saved before the fields reads with neither, and is written back without them (old backups and synced records unchanged)", () => {
    const old = recipeFromData(base);
    if (!old.ok) throw new Error(old.error);
    expect(old.value.role).toBeUndefined();
    expect(old.value.portion).toBeUndefined();
    const written = recipeToData(old.value) as Record<string, unknown>;
    expect("role" in written).toBe(false);
    expect("portion" in written).toBe(false);
    expect(recipeFromData({ ...base, role: null, portion: null }).ok).toBe(true);
  });

  it("round-trips a role and a range through the wire", () => {
    const read = recipeFromData({ ...base, role: "P", portion: { min: 0.5, max: 2 } });
    if (!read.ok) throw new Error(read.error);
    expect(read.value.role).toBe("P");
    expect(read.value.portion).toEqual({ min: 0.5, max: 2 });
    expect(recipeFromData(JSON.parse(JSON.stringify(recipeToData(read.value))))).toEqual({ ok: true, value: read.value });
  });

  it("refuses an unknown role or a range the domain refuses, in one line", () => {
    expect(recipeFromData({ ...base, role: "X" }).ok).toBe(false);
    expect(recipeFromData({ ...base, portion: { min: 3, max: 1 } })).toEqual({ ok: false, error: "recipe: invalid-portion" });
    expect(recipeFromData({ ...base, portion: { min: "1", max: 2 } }).ok).toBe(false);
  });
});

describe("foods: Nutri-Score and photo", () => {
  const IMG = "https://images.openfoodfacts.org/images/products/800/000/000/0019/front_it.4.200.jpg";
  const BIG = "https://images.openfoodfacts.org/images/products/800/000/000/0019/front_it.4.400.jpg";
  const SCORE = { grade: "c", source: "open-food-facts", readFrom: { basis: "g", per100: { kcal: 360, protein: 7, carbs: 79, fat: 0.6 } } };
  const OWN = { source: "own", path: "9f1c2d3e-0000-4000-8000-000000000001/thumb.webp", bytes: 20_480, updatedAt: 1_793_000_000_000 };

  it("a food from before these fields is valid, has neither, and is written without them", () => {
    const old = foodFromData(validFoodData());
    expect(old.ok && old.value.nutriScore).toBeNull();
    expect(old.ok && old.value.photo).toBeNull();
    if (!old.ok) return;
    const written = foodToData(old.value) as Record<string, unknown>;
    expect("nutriScore" in written).toBe(false);
    expect("photo" in written).toBe(false);
    expect(foodFromData({ ...validFoodData(), nutriScore: null, photo: null }).ok).toBe(true);
  });

  it("round-trips the letter with its fingerprint, and each kind of photo, also through JSON text", () => {
    for (const photo of [{ source: "open-food-facts", url: IMG, largeUrl: BIG, attribution: "Foto: Open Food Facts contributors, CC BY-SA" }, { source: "open-food-facts", url: IMG }, OWN]) {
      const read = foodFromData({ ...validFoodData(), nutriScore: SCORE, photo });
      expect(read.ok).toBe(true);
      if (!read.ok) return;
      expect(read.value.nutriScore).toEqual({ grade: "c", source: "open-food-facts", readFrom: { basis: "g", per100: { kcal: 360, protein: 7, carbs: 79, fat: 0.6, fibre: null, sugars: null, saturated: null, salt: null } } });
      const again = foodFromData(viaWire(foodToData(read.value)));
      expect(again).toEqual(read);
    }
  });

  it("the stored letter and photo have the documented shape; a null largeUrl is not written", () => {
    const read = foodFromData({ ...validFoodData(), nutriScore: SCORE, photo: { source: "open-food-facts", url: IMG } });
    if (!read.ok) throw new Error(read.error);
    const data = viaWire(foodToData(read.value)) as { nutriScore: unknown; photo: unknown };
    expect(data.nutriScore).toMatchObject({ grade: "c", source: "open-food-facts", readFrom: { basis: "g", per100: { kcal: 360, fibre: null } } });
    expect(data.photo).toEqual({ source: "open-food-facts", url: IMG, attribution: "Foto: Open Food Facts contributors, CC BY-SA 3.0" });
  });

  it("the attribution comes from the domain: a stored one is ignored", () => {
    const read = foodFromData({ ...validFoodData(), photo: { source: "open-food-facts", url: IMG, attribution: "Photo by someone else" } });
    expect(read.ok && read.value.photo).toMatchObject({ attribution: "Foto: Open Food Facts contributors, CC BY-SA 3.0" });
  });

  it("a letter typed by the person has no stored fingerprint and takes the values the food has when read", () => {
    const read = foodFromData({ ...validFoodData(), nutriScore: { grade: "b", source: "user" } });
    expect(read.ok && read.value.nutriScore?.readFrom.per100.kcal).toBe(360);
  });

  it("fields from a newer app version inside them are ignored on read, and the record still passes the collection schema", () => {
    const rich = { ...validFoodData(), nutriScore: { ...SCORE, algorithm: "2023", readFrom: { ...SCORE.readFrom, at: "2026-11-04" } }, photo: { source: "open-food-facts", url: IMG, width: 200 }, futureField: 1 };
    const plain = foodFromData({ ...validFoodData(), nutriScore: SCORE, photo: { source: "open-food-facts", url: IMG } });
    expect(foodFromData(rich)).toEqual(plain);
    const row = { collection: "foods", id: FOOD_ID, data: rich, hlc: stamp(100), deleted: false };
    expect(validateRecord(row, DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    const written = JSON.stringify(foodToData((plain as { ok: true; value: Food }).value));
    expect(written).not.toContain("algorithm");
    expect(written).not.toContain("width");
  });

  it.each([
    ["an upper-case grade", { nutriScore: { ...SCORE, grade: "C" } }],
    ["a sixth grade", { nutriScore: { ...SCORE, grade: "f" } }],
    ["a grade as a number", { nutriScore: { ...SCORE, grade: 3 } }],
    ["an AI estimate as the source", { nutriScore: { ...SCORE, source: "ai-estimate" } }],
    ["an Open Food Facts letter without its fingerprint", { nutriScore: { grade: "c", source: "open-food-facts" } }],
    ["a fingerprint with a negative value", { nutriScore: { ...SCORE, readFrom: { basis: "g", per100: { kcal: -1 } } } }],
    ["a fingerprint with a text value", { nutriScore: { ...SCORE, readFrom: { basis: "g", per100: { kcal: "360" } } } }],
    ["a letter as a bare string", { nutriScore: "c" }],
    ["a http picture", { photo: { source: "open-food-facts", url: IMG.replace("https", "http") } }],
    ["a picture on another host", { photo: { source: "open-food-facts", url: "https://example.com/a.jpg" } }],
    ["a javascript: picture", { photo: { source: "open-food-facts", url: "javascript:alert(1)" } }],
    ["a data: picture", { photo: { source: "open-food-facts", url: "data:image/png;base64,AAAA" } }],
    ["a bad larger picture", { photo: { source: "open-food-facts", url: IMG, largeUrl: "http://images.openfoodfacts.org/a.jpg" } }],
    ["an own photo with .. in the path", { photo: { ...OWN, path: "u/../other.webp" } }],
    ["an own photo with a leading slash", { photo: { ...OWN, path: "/u/thumb.webp" } }],
    ["an own photo over 256 KB", { photo: { ...OWN, bytes: 262_145 } }],
    ["an own photo of zero bytes", { photo: { ...OWN, bytes: 0 } }],
    ["an own photo with a fractional size", { photo: { ...OWN, bytes: 10.5 } }],
    ["an own photo without a date", { photo: { source: "own", path: OWN.path, bytes: OWN.bytes } }],
    ["a photo from an unknown source", { photo: { source: "camera", url: IMG } }],
    ["a photo as a bare string", { photo: IMG }],
  ])("rejects %s with a one-line reason", (_label, patch) => {
    expectOneLine(foodFromData({ ...validFoodData(), ...patch }));
  });
});

describe("food with a reference source", () => {
  const reference = { provider: "usda-fdc", id: "170903", name: "Yogurt, Greek, plain, nonfat", dataType: "SR Legacy", accessedAt: fromDayNumber(20_397) } as const;

  it("round-trips the reference record, and the source stays «reference»", () => {
    const made = createFood({ id: uuid(901), name: "Yogurt greco", basis: "g", per100: { kcal: 59 }, source: "reference", confirmed: false, reference });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    const data = foodToData(made.value);
    expect(data).toMatchObject({ source: "reference", reference });
    expect(foodFromData(data)).toEqual({ ok: true, value: made.value });
  });

  it("a food saved before the reference source existed reads as it did, without a reference", () => {
    const old = { id: uuid(902), name: "Pane", basis: "g", per100: { kcal: 250 }, source: "user", confirmed: true };
    const back = foodFromData(old);
    expect(back.ok && back.value.reference).toBeNull();
    expect(back.ok && foodToData(back.value)).not.toHaveProperty("reference");
  });

  it("a «reference» food without its record is refused, not repaired", () => {
    expect(foodFromData({ id: uuid(903), name: "x", basis: "g", per100: {}, source: "reference" }).ok).toBe(false);
  });
});

describe("a planned treat (free kcal in a plan item)", () => {
  const treat = (free: unknown) => ({ id: uuid(1), day: "2026-11-10", slot: "dinner", ref: { kind: "free", free } });

  it("round-trips, keeping an unknown macro unknown (absent), never 0", () => {
    const read = planItemFromData(treat({ kcal: 800, protein: 12, source: "estimated", label: "Pizza" }));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.value.ref).toMatchObject({ kind: "free", free: { kcal: 800, protein: 12, carbs: null, fat: null, label: "Pizza" } });
    const data = planItemToData(read.value) as { ref: { free: Record<string, unknown> } };
    expect("carbs" in data.ref.free).toBe(false);
    expect(planItemFromData(data).ok).toBe(true);
  });

  it.each([
    ["zero kcal", { kcal: 0, source: "declared" }],
    ["absurd kcal", { kcal: 99_999, source: "declared" }],
    ["negative macro", { kcal: 300, carbs: -1, source: "declared" }],
    ["unknown source", { kcal: 300, source: "guess" }],
    ["kcal as text", { kcal: "300", source: "declared" }],
  ])("rejects %s with a one-line message", (_label, free) => {
    expectOneLine(planItemFromData(treat(free)));
  });
});

describe("a skipped plan item", () => {
  const base = { id: uuid(1), day: "2026-11-10", slot: "lunch", ref: { kind: "food", foodId: uuid(2), quantity: { amount: 100, unit: "g" } } };

  it("round-trips, and a record from before it existed reads as not skipped, without the key", () => {
    const skipped = planItemFromData({ ...base, skipped: true });
    expect(skipped.ok && skipped.value.skipped).toBe(true);
    if (skipped.ok) expect((planItemToData(skipped.value) as { skipped?: boolean }).skipped).toBe(true);
    const old = planItemFromData(base);
    expect(old.ok).toBe(true);
    if (old.ok) {
      expect("skipped" in old.value).toBe(false);
      expect("skipped" in (planItemToData(old.value) as object)).toBe(false);
    }
  });

  it("rejects a skipped that is not a boolean, with a one-line message", () => {
    expectOneLine(planItemFromData({ ...base, skipped: "yes" }));
  });
});
