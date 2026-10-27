import type { IsoDate } from "./calendar";
import { addDays } from "./calendar";
import { convertQuantity, type Conversion, type Quantity, type QuantityError } from "./quantity";
import { err, ok, type Result } from "./result";

/** Decimal places of each supported currency. Money is always whole minor units (cents). */
const EXPONENT = { EUR: 2, USD: 2, GBP: 2, CHF: 2 } as const;
export type Currency = keyof typeof EXPONENT;

declare const moneyBrand: unique symbol;
export type Money = Readonly<{ minor: number; currency: Currency; [moneyBrand]: true }>;

export type MoneyError = "invalid-amount" | "invalid-currency" | "invalid-factor" | "currency-mismatch" | "out-of-range";

export function isCurrency(value: unknown): value is Currency {
  return typeof value === "string" && Object.hasOwn(EXPONENT, value);
}

export function minorUnitsPerMajor(currency: Currency): number {
  return 10 ** EXPONENT[currency];
}

export function createMoney(minor: number, currency: Currency): Result<Money, MoneyError> {
  if (!isCurrency(currency)) return err("invalid-currency");
  if (typeof minor !== "number" || !Number.isSafeInteger(minor) || minor < 0) return err("invalid-amount");
  return ok(Object.freeze({ minor: minor === 0 ? 0 : minor, currency }) as Money);
}

/** Round half up for a non-negative finite number (no Math: the domain is pure). */
function roundHalfUp(x: number): number {
  const whole = x - (x % 1);
  return x - whole >= 0.5 ? whole + 1 : whole;
}

export function addMoney(a: Money, b: Money): Result<Money, MoneyError> {
  if (a.currency !== b.currency) return err("currency-mismatch");
  const sum = a.minor + b.minor;
  return Number.isSafeInteger(sum) ? createMoney(sum, a.currency) : err("out-of-range");
}

/** Scale by a non-negative factor and round half up to a whole minor unit. */
export function scaleMoney(money: Money, factor: number): Result<Money, MoneyError> {
  if (typeof factor !== "number" || !Number.isFinite(factor) || factor < 0) return err("invalid-factor");
  const scaled = roundHalfUp(money.minor * factor);
  return Number.isSafeInteger(scaled) ? createMoney(scaled, money.currency) : err("out-of-range");
}

export function compareMoney(a: Money, b: Money): Result<-1 | 0 | 1, MoneyError> {
  if (a.currency !== b.currency) return err("currency-mismatch");
  return ok(a.minor < b.minor ? -1 : a.minor > b.minor ? 1 : 0);
}

/**
 * Where a price comes from. An `ai-estimate` is a generated guess, never a verified market price:
 * it stays marked as such even after the user confirms it.
 */
export const PRICE_SOURCES = ["user", "observed", "ai-estimate"] as const;
export type PriceSource = (typeof PRICE_SOURCES)[number];

declare const priceBrand: unique symbol;
/** `money` for the reference quantity `per` (for example 2.30 EUR for 1 kg). */
export type Price = Readonly<{
  money: Money;
  per: Quantity;
  source: PriceSource;
  asOf: IsoDate;
  confirmed: boolean;
  [priceBrand]: true;
}>;

export type PriceError = MoneyError | QuantityError | "invalid-reference" | "invalid-source";

export function createPrice(
  money: Money,
  per: Quantity,
  source: PriceSource,
  asOf: IsoDate,
  confirmed: boolean,
): Result<Price, PriceError> {
  if (!(PRICE_SOURCES as readonly string[]).includes(source)) return err("invalid-source");
  if (per.amount <= 0) return err("invalid-reference");
  // A price the user typed is confirmed by definition; other sources wait for an explicit yes.
  return ok(Object.freeze({ money, per, source, asOf, confirmed: source === "user" ? true : confirmed }) as Price);
}

export function confirmPrice(price: Price): Price {
  return Object.freeze({ ...price, confirmed: true }) as Price;
}

/** A cost carries whether any part of it is not a confirmed, non-generated price. */
export type Cost = Readonly<{ money: Money; estimated: boolean }>;

export function costOf(price: Price, quantity: Quantity, conversion?: Conversion): Result<Cost, PriceError> {
  const inReference = convertQuantity(quantity, price.per.unit, conversion);
  if (!inReference.ok) return inReference;
  const money = scaleMoney(price.money, inReference.value.amount / price.per.amount);
  if (!money.ok) return money;
  return ok({ money: money.value, estimated: price.source === "ai-estimate" || !price.confirmed });
}

export function sumCosts(costs: readonly Cost[], currency: Currency): Result<Cost, MoneyError> {
  let total = createMoney(0, currency);
  let estimated = false;
  for (const cost of costs) {
    if (!total.ok) return total;
    total = addMoney(total.value, cost.money);
    estimated = estimated || cost.estimated;
  }
  return total.ok ? ok({ money: total.value, estimated }) : total;
}

/** A price is stale when it is older than `maxAgeDays` at `today`. */
export function isPriceStale(price: Price, today: IsoDate, maxAgeDays: number): boolean {
  return addDays(price.asOf, maxAgeDays) < today;
}
