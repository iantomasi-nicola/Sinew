import { z } from "zod";
import { createExtraItem, createPrice, isIsoDate, PRICE_SOURCES, ok, type ExtraItem, type IsoDate, type Money, type Price, type Result } from "@sinew/domain";
import { fail, IdSchema, moneyFrom, MoneyDataSchema, moneyTo, parseWith, QuantityDataSchema, quantityFrom, quantityTo, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for what things cost: `food_prices` (the current price of one food, with where it comes from) and
 * `shopping_extras` (things to buy that are not food), and `extra_purchases` (the last time each extra was bought). Same rules as the other bridges: reading goes through the domain
 * factories and ends in a one-line error, writing emits only the fields this version knows, unknown fields are ignored.
 * An estimate stays an estimate across the round trip: `source` and `confirmed` are stored as they are.
 */

/** One record per food: its current price. Older prices are not kept here. */
export type FoodPrice = Readonly<{ id: string; foodId: string; price: Price }>;

// ---------------------------------------------------------------- food prices

export const FoodPriceDataSchema = z.object({
  id: IdSchema,
  foodId: IdSchema,
  money: MoneyDataSchema,
  per: QuantityDataSchema,
  source: z.enum(PRICE_SOURCES),
  asOf: z.string(),
  confirmed: z.boolean(),
});

export function foodPriceToData(p: FoodPrice): Json {
  return {
    id: p.id,
    foodId: p.foodId,
    money: moneyTo(p.price.money),
    per: quantityTo(p.price.per),
    source: p.price.source,
    asOf: p.price.asOf,
    confirmed: p.price.confirmed,
  };
}

export function foodPriceFromData(data: unknown): Result<FoodPrice, string> {
  const parsed = parseWith(FoodPriceDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (!isIsoDate(raw.asOf)) return fail("asOf", "not a real calendar date (YYYY-MM-DD)");
  const money = moneyFrom("money", raw.money);
  if (!money.ok) return money;
  const per = quantityFrom("per", raw.per);
  if (!per.ok) return per;
  const price = createPrice(money.value, per.value, raw.source, raw.asOf, raw.confirmed);
  return price.ok ? ok({ id: raw.id, foodId: raw.foodId, price: price.value }) : fail("price", price.error);
}

// ---------------------------------------------------------------- shopping extras

export const ShoppingExtraDataSchema = z.object({
  id: IdSchema,
  name: z.string(),
  expectedPrice: MoneyDataSchema.optional(),
  repeatEveryDays: z.number().optional(),
});

export function shoppingExtraToData(e: ExtraItem): Json {
  return {
    id: e.id,
    name: e.name,
    ...(e.expectedPrice === undefined ? {} : { expectedPrice: moneyTo(e.expectedPrice) }),
    ...(e.repeatEveryDays === undefined ? {} : { repeatEveryDays: e.repeatEveryDays }),
  };
}

export function shoppingExtraFromData(data: unknown): Result<ExtraItem, string> {
  const parsed = parseWith(ShoppingExtraDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  let expectedPrice: ExtraItem["expectedPrice"];
  if (raw.expectedPrice !== undefined) {
    const money = moneyFrom("expectedPrice", raw.expectedPrice);
    if (!money.ok) return money;
    expectedPrice = money.value;
  }
  const made = createExtraItem({
    id: raw.id,
    name: raw.name,
    ...(expectedPrice === undefined ? {} : { expectedPrice }),
    ...(raw.repeatEveryDays === undefined ? {} : { repeatEveryDays: raw.repeatEveryDays }),
  });
  return made.ok ? made : fail("extra", made.error);
}

// ---------------------------------------------------------------- extra purchases

/**
 * One purchase of an extra. Older versions kept ONE record per extra (the last purchase); now there is one per extra and day (its id is derived
 * from both), so two devices ticking the same extra the same day write the same record and every day paid stays in the history.
 * `paidSource` says where `paid` came from: `typed` (the person's own amount) or `expected` (the extra's declared expected price, an estimate).
 */
export type ExtraPurchase = Readonly<{ id: string; extraId: string; day: IsoDate; paid?: Money; paidSource?: "typed" | "expected" }>;

export const ExtraPurchaseDataSchema = z.object({
  id: IdSchema,
  extraId: IdSchema,
  day: z.string(),
  paid: MoneyDataSchema.optional(),
  paidSource: z.enum(["typed", "expected"]).optional(),
});

export function extraPurchaseToData(p: ExtraPurchase): Json {
  return { id: p.id, extraId: p.extraId, day: p.day, ...(p.paid === undefined ? {} : { paid: moneyTo(p.paid) }), ...(p.paid === undefined || p.paidSource === undefined ? {} : { paidSource: p.paidSource }) };
}

export function extraPurchaseFromData(data: unknown): Result<ExtraPurchase, string> {
  const parsed = parseWith(ExtraPurchaseDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (!isIsoDate(raw.day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
  let paid: Money | undefined;
  if (raw.paid !== undefined) {
    const money = moneyFrom("paid", raw.paid);
    if (!money.ok) return money;
    paid = money.value;
  }
  return ok({ id: raw.id, extraId: raw.extraId, day: raw.day, ...(paid === undefined ? {} : { paid }), ...(paid === undefined || raw.paidSource === undefined ? {} : { paidSource: raw.paidSource }) });
}

// ---------------------------------------------------------------- collection schemas

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const PRICE_COLLECTION_SCHEMAS: CollectionSchemas = {
  food_prices: viaFactory(foodPriceFromData),
  shopping_extras: viaFactory(shoppingExtraFromData),
  extra_purchases: viaFactory(extraPurchaseFromData),
};
