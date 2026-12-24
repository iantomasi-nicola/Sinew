import { z } from "zod";
import { createMoney, err, isCurrency, isIsoDate, minorUnitsPerMajor, ok, type Currency, type IsoDate, type Money, type Result } from "@sinew/domain";
import { looseNumber, offHttpError, parseOffJson, type OffError, type OffHttpResponse } from "./off-records";

/**
 * Open Prices (prices.openfoodfacts.org, open data under the ODbL): the prices other people photographed for a barcode. Untrusted, like everything from the
 * network: a row that cannot be read is counted and left out. Nothing here becomes the athlete's price: it is a proposal the screen shows
 * with its day and place. The shape was observed on a real answer (24/12/2026).
 */

export type OpenPrice = Readonly<{
  /** What one package cost, before any discount when the source tells them apart. */
  money: Money;
  day: IsoDate;
  discounted: boolean;
  /** What the package holds, in grams or millilitres, when the source knows. */
  pack: Readonly<{ amount: number; unit: "g" | "ml" }> | null;
  shop: string | null;
  city: string | null;
  /** Two letters («IT»): the same product costs differently abroad, so the screen says where. */
  country: string | null;
}>;

/** Newest first. `skipped`: rows left out (another currency, a price by weight, a duplicate, an unreadable row). */
export type OpenPrices = Readonly<{ prices: readonly OpenPrice[]; skipped: number }>;

/** A field that may be missing altogether: a row without it is still a row. */
const anything = z.unknown().optional();
const text = anything.transform((v): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, 80) : null));
const RowSchema = z.object({
  type: z.literal("PRODUCT").nullish(),
  price: anything.transform(looseNumber),
  price_without_discount: anything.transform(looseNumber),
  price_is_discounted: anything.transform((v) => v === true),
  price_per: anything,
  currency: z.string(),
  date: z.string(),
  duplicate_of: anything,
  product: z.object({ product_quantity: anything.transform(looseNumber), product_quantity_unit: anything }).nullish(),
  location: z.object({ osm_name: text, osm_brand: text, osm_address_city: text, osm_address_country_code: text }).nullish(),
});
const AnswerSchema = z.object({ items: z.array(z.unknown()) });

const MAX_PRICE = 100_000;

function moneyOf(amount: number, currency: Currency): Money | null {
  // Whole cents from a decimal the service prints with two digits.
  const made = createMoney(Math.round(amount * minorUnitsPerMajor(currency)), currency);
  return made.ok && made.value.minor > 0 ? made.value : null;
}

function rowOf(raw: unknown, currency: Currency): OpenPrice | null {
  const parsed = RowSchema.safeParse(raw);
  if (!parsed.success) return null;
  const r = parsed.data;
  if (r.duplicate_of !== null && r.duplicate_of !== undefined) return null;
  // «price_per» is set for loose goods (per kilogram): not the price of a package.
  if (r.price_per !== null && r.price_per !== undefined) return null;
  if (!isCurrency(r.currency) || r.currency !== currency || !isIsoDate(r.date)) return null;
  const amount = r.price_is_discounted && r.price_without_discount !== null ? r.price_without_discount : r.price;
  if (amount === null || amount <= 0 || amount > MAX_PRICE) return null;
  const money = moneyOf(amount, currency);
  if (money === null) return null;
  const quantity = r.product?.product_quantity ?? null;
  const unit = r.product?.product_quantity_unit;
  const pack = quantity !== null && quantity > 0 && (unit === "g" || unit === "ml") ? { amount: quantity, unit } : null;
  return {
    money,
    day: r.date,
    // The full price was used when it is known: then the row is not a discount price any more.
    discounted: r.price_is_discounted && r.price_without_discount === null,
    pack: pack as OpenPrice["pack"],
    shop: r.location?.osm_brand ?? r.location?.osm_name ?? null,
    city: r.location?.osm_address_city ?? null,
    country: r.location?.osm_address_country_code?.toUpperCase() ?? null,
  };
}

/** The prices in `currency` of an answer, newest first. No row at all is an empty list, not an error. */
export function readOpenPrices(response: OffHttpResponse, currency: Currency): Result<OpenPrices, OffError> {
  if (response.status < 200 || response.status > 299) return err(offHttpError(response.status, response.retryAfter));
  const body = parseOffJson(response.text);
  if (!body.ok) return body;
  const parsed = AnswerSchema.safeParse(body.value);
  if (!parsed.success) return err({ kind: "invalid-payload", message: "Open Prices sent no list of prices" });
  const prices = parsed.data.items.flatMap((item) => rowOf(item, currency) ?? []);
  return ok({ prices: prices.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : a.money.minor - b.money.minor)), skipped: parsed.data.items.length - prices.length });
}
