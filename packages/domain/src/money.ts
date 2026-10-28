import type { IsoDate } from "./calendar";
import { addDays } from "./calendar";
import { conversionRatios, type Conversion, type Quantity, type QuantityError } from "./quantity";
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

/** An exact non-negative fraction. */
type Fraction = { readonly num: bigint; readonly den: bigint };

/**
 * The exact value of a finite non-negative number, read as the shortest decimal that prints it (`String`): the
 * number a person typed or a file stored (0.285 is 285/1000, not the binary double just below it). No Math: the
 * domain is pure.
 */
function exactDecimal(x: number): Fraction {
  const [mantissa = "0", exponentText = "0"] = String(x).split("e");
  const [whole = "0", fraction = ""] = mantissa.split(".");
  const exponent = Number(exponentText) - fraction.length;
  const digits = BigInt(`${whole}${fraction}`);
  return exponent >= 0 ? { num: digits * 10n ** BigInt(exponent), den: 1n } : { num: digits, den: 10n ** BigInt(-exponent) };
}

/**
 * `minor × Π times ÷ Π over`, computed as an exact fraction and rounded half up once, at the end. Every
 * factor must be finite and non-negative, every divisor finite and positive.
 */
function scaleExactly(money: Money, times: readonly number[], over: readonly number[]): Result<Money, MoneyError> {
  if (!times.every((f) => typeof f === "number" && Number.isFinite(f) && f >= 0)) return err("invalid-factor");
  if (!over.every((d) => typeof d === "number" && Number.isFinite(d) && d > 0)) return err("invalid-factor");
  let num = BigInt(money.minor);
  let den = 1n;
  for (const f of times.map(exactDecimal)) {
    num *= f.num;
    den *= f.den;
  }
  for (const d of over.map(exactDecimal)) {
    num *= d.den;
    den *= d.num;
  }
  // Half up: floor((2·num + den) / (2·den)).
  const rounded = (2n * num + den) / (2n * den);
  return rounded <= BigInt(Number.MAX_SAFE_INTEGER) ? createMoney(Number(rounded), money.currency) : err("out-of-range");
}

export function addMoney(a: Money, b: Money): Result<Money, MoneyError> {
  if (a.currency !== b.currency) return err("currency-mismatch");
  const sum = a.minor + b.minor;
  return Number.isSafeInteger(sum) ? createMoney(sum, a.currency) : err("out-of-range");
}

/**
 * Scale by `factor / divisor` (a non-negative factor, a positive divisor, 1 by default) and round half up to a
 * whole minor unit. The fraction is exact: give a share as `scaleMoney(m, 1, servings)`, not `1 / servings`, and
 * no half cent is lost to floating point.
 */
export function scaleMoney(money: Money, factor: number, divisor = 1): Result<Money, MoneyError> {
  return scaleExactly(money, [factor], [divisor]);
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
  const ratios = conversionRatios(quantity.unit, price.per.unit, conversion);
  if (!ratios.ok) return ratios;
  // money × quantity (in the reference unit) ÷ reference amount, as one exact fraction: no float in between.
  const money = scaleExactly(price.money, [quantity.amount, ...ratios.value.map(([n]) => n)], [price.per.amount, ...ratios.value.map(([, d]) => d)]);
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
