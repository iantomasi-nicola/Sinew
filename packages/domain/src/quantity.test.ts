import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { addQuantities, convertQuantity, createConversion, createQuantity, scaleQuantity } from './quantity';
import type { Quantity, Unit } from './quantity';
import type { Result } from './result';

function value<T, E extends string>(result: Result<T, E>): T {
  if (!result.ok) throw new Error(`Unexpected domain error: ${result.error}`);
  return result.value;
}

function quantity<U extends Unit>(amount: number, unit: U): Quantity<U> {
  return value(createQuantity(amount, unit));
}

describe('known quantities', () => {
  it('preserves zero as known and rejects an unknown amount', () => {
    expect(createQuantity(0, 'g')).toEqual({ ok: true, value: { amount: 0, unit: 'g' } });
    // @ts-expect-error An unknown amount is not a known quantity, including at runtime.
    expect(createQuantity(null, 'g')).toEqual({ ok: false, error: 'invalid-amount' });
  });

  it.each([NaN, Infinity, -Infinity, -1])('rejects invalid amount %s', (amount) => {
    expect(createQuantity(amount, 'g')).toEqual({ ok: false, error: 'invalid-amount' });
  });

  it('rejects undeclared units instead of guessing', () => {
    // @ts-expect-error Runtime guard for JavaScript callers; ounces are not a supported unit.
    expect(createQuantity(1, 'oz')).toEqual({ ok: false, error: 'invalid-unit' });
  });

  it('normalizes negative zero and freezes its value object', () => {
    const result = quantity(-0, 'piece');
    expect(Object.is(result.amount, -0)).toBe(false);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it.each([
    [1.25, 'kg', 'g', 1250],
    [250, 'g', 'kg', 0.25],
    [0.75, 'l', 'ml', 750],
    [125, 'ml', 'l', 0.125],
    [2, 'piece', 'piece', 2],
    [0.5, 'pack', 'pack', 0.5],
  ] as const)('converts %s %s to %s', (amount, from, to, expected) => {
    expect(value(convertQuantity(quantity(amount, from), to)))
      .toEqual({ amount: expected, unit: to });
  });
});

describe('explicit cross-dimension conversions', () => {
  it.each([
    ['ml', 'g'], ['piece', 'g'], ['pack', 'piece'], ['g', 'l'],
  ] as const)('requires a declared ratio from %s to %s, even for zero', (from, to) => {
    for (const amount of [0, 1]) {
      expect(convertQuantity(quantity(amount, from), to))
        .toEqual({ ok: false, error: 'conversion-required' });
    }
  });

  it('uses a declared density in both directions with unit scaling', () => {
    // Synthetic product: 100 ml weighs 80 g; no water-density assumption.
    const density = value(createConversion(quantity(100, 'ml'), quantity(80, 'g')));
    expect(value(convertQuantity(quantity(0.25, 'l'), 'g', density)).amount).toBe(200);
    expect(value(convertQuantity(quantity(0.2, 'kg'), 'ml', density)).amount).toBe(250);
  });

  it('uses declared piece mass and permits fractional pieces', () => {
    const piece = value(createConversion(quantity(1, 'piece'), quantity(50, 'g')));
    expect(value(convertQuantity(quantity(1.5, 'piece'), 'g', piece)).amount).toBe(75);
    expect(value(convertQuantity(quantity(0.1, 'kg'), 'piece', piece)).amount).toBe(2);
  });

  it('uses the declared pack size and does not invent a chained conversion', () => {
    const pack = value(createConversion(quantity(1, 'pack'), quantity(6, 'piece')));
    expect(value(convertQuantity(quantity(0.5, 'pack'), 'piece', pack)).amount).toBe(3);
    expect(convertQuantity(quantity(1, 'pack'), 'g', pack))
      .toEqual({ ok: false, error: 'incompatible-conversion' });
    expect(Object.isFrozen(pack)).toBe(true);
  });

  it('rejects zero-sized ratios and conflicting same-dimension declarations', () => {
    expect(createConversion(quantity(0, 'piece'), quantity(50, 'g')))
      .toEqual({ ok: false, error: 'invalid-conversion' });
    expect(createConversion(quantity(1, 'pack'), quantity(0, 'g')))
      .toEqual({ ok: false, error: 'invalid-conversion' });
    expect(createConversion(quantity(1, 'kg'), quantity(900, 'g')))
      .toEqual({ ok: false, error: 'invalid-conversion' });
  });

  it('does not let an unrelated ratio override standard SI conversion', () => {
    const piece = value(createConversion(quantity(1, 'piece'), quantity(50, 'g')));
    expect(value(convertQuantity(quantity(1, 'kg'), 'g', piece)).amount).toBe(1000);
  });
});

describe('quantity arithmetic and range', () => {
  it('adds compatible quantities in the left unit without mutating inputs', () => {
    const left = quantity(0.5, 'kg');
    const right = quantity(250, 'g');
    expect(value(addQuantities(left, right))).toEqual({ amount: 0.75, unit: 'kg' });
    expect(left.amount).toBe(0.5);
    expect(right.amount).toBe(250);
    expect(addQuantities(left, quantity(1, 'ml')))
      .toEqual({ ok: false, error: 'conversion-required' });
  });

  it('scales a quantity with an explicit finite nonnegative factor', () => {
    expect(value(scaleQuantity(quantity(250, 'g'), 1.5)).amount).toBe(375);
    expect(value(scaleQuantity(quantity(250, 'g'), 0)).amount).toBe(0);
    for (const factor of [-1, NaN, Infinity]) {
      expect(scaleQuantity(quantity(250, 'g'), factor))
        .toEqual({ ok: false, error: 'invalid-factor' });
    }
  });

  it('reports overflow and underflow instead of producing infinity or false zero', () => {
    expect(convertQuantity(quantity(Number.MAX_VALUE, 'kg'), 'g'))
      .toEqual({ ok: false, error: 'out-of-range' });
    expect(convertQuantity(quantity(Number.MIN_VALUE, 'g'), 'kg'))
      .toEqual({ ok: false, error: 'out-of-range' });
    expect(scaleQuantity(quantity(Number.MAX_VALUE, 'g'), 2))
      .toEqual({ ok: false, error: 'out-of-range' });
    expect(scaleQuantity(quantity(Number.MIN_VALUE, 'g'), 0.5))
      .toEqual({ ok: false, error: 'out-of-range' });
    expect(addQuantities(quantity(Number.MAX_VALUE, 'g'), quantity(Number.MAX_VALUE, 'g')))
      .toEqual({ ok: false, error: 'out-of-range' });
  });

  it('round-trips generated SI quantities within floating-point precision', () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 1_000_000_000 }),
      fc.constantFrom(['g', 'kg'] as const, ['ml', 'l'] as const),
      (millibase, units) => {
        const original = quantity(millibase / 1000, units[0]);
        const converted = value(convertQuantity(original, units[1]));
        const roundTrip = value(convertQuantity(converted, units[0]));
        const error = roundTrip.amount - original.amount;
        const scale = original.amount > 1 ? original.amount : 1;
        expect(error < 0 ? -error : error).toBeLessThanOrEqual(scale * Number.EPSILON * 4);
      },
    ), { seed: 20261101, numRuns: 300 });
  });

  it('conserves declared pack contents under generated fractional scaling', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 100 }),
      fc.integer({ min: 0, max: 100 }),
      (piecesPerPack, halfPacks) => {
        const ratio = value(createConversion(quantity(1, 'pack'), quantity(piecesPerPack, 'piece')));
        const converted = value(convertQuantity(quantity(halfPacks / 2, 'pack'), 'piece', ratio));
        expect(converted.amount).toBe((halfPacks * piecesPerPack) / 2);
      },
    ), { seed: 20261102, numRuns: 300 });
  });
});
