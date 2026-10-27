import type { Result } from './result';

const units = {
  g: { dimension: 'mass', scale: 1 },
  kg: { dimension: 'mass', scale: 1000 },
  ml: { dimension: 'volume', scale: 1 },
  l: { dimension: 'volume', scale: 1000 },
  piece: { dimension: 'count', scale: 1 },
  pack: { dimension: 'pack', scale: 1 },
} as const;

export type Unit = keyof typeof units;

export function isUnit(value: unknown): value is Unit {
  return typeof value === "string" && Object.hasOwn(units, value);
}
declare const quantityBrand: unique symbol;
declare const conversionBrand: unique symbol;

export type Quantity<U extends Unit = Unit> = Readonly<{
  amount: number;
  unit: U;
  [quantityBrand]: true;
}>;

/** Explicit declaration that `from` and `to` represent equal physical content. */
export type Conversion = Readonly<{
  from: Quantity;
  to: Quantity;
  [conversionBrand]: true;
}>;

export type QuantityError =
  | 'invalid-amount'
  | 'invalid-unit'
  | 'invalid-factor'
  | 'invalid-conversion'
  | 'conversion-required'
  | 'incompatible-conversion'
  | 'out-of-range';

export function createQuantity<U extends Unit>(amount: number, unit: U): Result<Quantity<U>, QuantityError> {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
    return { ok: false, error: 'invalid-amount' };
  }
  if (typeof unit !== 'string' || !Object.hasOwn(units, unit)) {
    return { ok: false, error: 'invalid-unit' };
  }
  // The nominal type can only be produced here, after runtime validation.
  const value = Object.freeze({ amount: amount === 0 ? 0 : amount, unit }) as Quantity<U>;
  return { ok: true, value };
}

export function createConversion(from: Quantity, to: Quantity): Result<Conversion, QuantityError> {
  if (from.amount <= 0 || to.amount <= 0 || units[from.unit].dimension === units[to.unit].dimension) {
    return { ok: false, error: 'invalid-conversion' };
  }
  return { ok: true, value: Object.freeze({ from, to }) as Conversion };
}

function computedQuantity<U extends Unit>(amount: number, unit: U, positiveExpected: boolean): Result<Quantity<U>, QuantityError> {
  if (!Number.isFinite(amount) || (positiveExpected && amount === 0)) {
    return { ok: false, error: 'out-of-range' };
  }
  return createQuantity(amount, unit);
}

export function convertQuantity<U extends Unit>(
  source: Quantity,
  target: U,
  conversion?: Conversion,
): Result<Quantity<U>, QuantityError> {
  if (typeof target !== 'string' || !Object.hasOwn(units, target)) {
    return { ok: false, error: 'invalid-unit' };
  }
  const sourceUnit = units[source.unit];
  const targetUnit = units[target];
  if (sourceUnit.dimension === targetUnit.dimension) {
    return computedQuantity(source.amount * (sourceUnit.scale / targetUnit.scale), target, source.amount > 0);
  }
  if (conversion === undefined) return { ok: false, error: 'conversion-required' };

  let from = conversion.from;
  let to = conversion.to;
  if (units[from.unit].dimension === targetUnit.dimension && units[to.unit].dimension === sourceUnit.dimension) {
    [from, to] = [to, from];
  }
  if (units[from.unit].dimension !== sourceUnit.dimension || units[to.unit].dimension !== targetUnit.dimension) {
    return { ok: false, error: 'incompatible-conversion' };
  }
  if (source.amount === 0) return createQuantity(0, target);

  const factor = (to.amount / from.amount)
    * (sourceUnit.scale / units[from.unit].scale)
    * (units[to.unit].scale / targetUnit.scale);
  if (!Number.isFinite(factor) || factor === 0) return { ok: false, error: 'out-of-range' };
  return computedQuantity(source.amount * factor, target, true);
}

/** No implicit cross-dimension conversion: convert explicitly before adding. */
export function addQuantities<U extends Unit>(left: Quantity<U>, right: Quantity): Result<Quantity<U>, QuantityError> {
  const converted = convertQuantity(right, left.unit);
  if (!converted.ok) return converted;
  return computedQuantity(left.amount + converted.value.amount, left.unit, left.amount > 0 || right.amount > 0);
}

export function scaleQuantity<U extends Unit>(source: Quantity<U>, factor: number): Result<Quantity<U>, QuantityError> {
  if (typeof factor !== 'number' || !Number.isFinite(factor) || factor < 0) {
    return { ok: false, error: 'invalid-factor' };
  }
  return computedQuantity(source.amount * factor, source.unit, source.amount > 0 && factor > 0);
}
