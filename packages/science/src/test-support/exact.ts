/** Exact arithmetic for the "second road" of every formula test: rationals on BigInt, never floats. */

const gcd = (a: bigint, b: bigint): bigint => {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
};

export class Fraction {
  readonly n: bigint;
  readonly d: bigint;

  constructor(n: bigint, d: bigint = 1n) {
    if (d === 0n) throw new RangeError("zero denominator");
    const g = gcd(n, d) || 1n;
    const sign = d < 0n ? -1n : 1n;
    this.n = (sign * n) / g;
    this.d = (sign * d) / g;
  }

  /** Exact value of a decimal literal such as "-2.261" (no float involved). */
  static of(decimal: string | number | bigint): Fraction {
    if (typeof decimal === "bigint") return new Fraction(decimal);
    const text = String(decimal);
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
    if (match === null) throw new RangeError(`not a plain decimal: ${text}`);
    const [, sign, whole, frac = ""] = match;
    const n = BigInt(`${whole}${frac}`) * (sign === "-" ? -1n : 1n);
    return new Fraction(n, 10n ** BigInt(frac.length));
  }

  add(o: Fraction): Fraction { return new Fraction(this.n * o.d + o.n * this.d, this.d * o.d); }
  sub(o: Fraction): Fraction { return new Fraction(this.n * o.d - o.n * this.d, this.d * o.d); }
  mul(o: Fraction): Fraction { return new Fraction(this.n * o.n, this.d * o.d); }
  div(o: Fraction): Fraction { return new Fraction(this.n * o.d, this.d * o.n); }

  toNumber(): number {
    const scale = 10n ** 40n;
    return Number((this.n * scale) / this.d) / 1e40;
  }
}

/** Least squares of y on x with exact rationals. */
export function exactOls(xs: readonly number[], ys: readonly number[]) {
  const n = new Fraction(BigInt(xs.length));
  const fx = xs.map((x) => Fraction.of(x));
  const fy = ys.map((y) => Fraction.of(y));
  const mean = (v: Fraction[]): Fraction => v.reduce((a, b) => a.add(b), Fraction.of(0)).div(n);
  const mx = mean(fx);
  const my = mean(fy);
  let sxx = Fraction.of(0);
  let sxy = Fraction.of(0);
  let syy = Fraction.of(0);
  fx.forEach((x, i) => {
    const dx = x.sub(mx);
    const dy = (fy[i] as Fraction).sub(my);
    sxx = sxx.add(dx.mul(dx));
    sxy = sxy.add(dx.mul(dy));
    syy = syy.add(dy.mul(dy));
  });
  const slope = sxy.div(sxx);
  return { slope, intercept: my.sub(slope.mul(mx)), sxx, ssr: syy.sub(slope.mul(sxy)) };
}

const DIGITS = 60n;
const SCALE = 10n ** DIGITS;

/** ratio^exponent to ~50 digits through exp(k ln r), both as fixed-point series (no floating point). */
export function exactPower(ratio: Fraction, exponent: Fraction): number {
  const fixed = (f: Fraction): bigint => (f.n * SCALE) / f.d;
  const mul = (a: bigint, b: bigint): bigint => (a * b) / SCALE;
  // ln r = 2 * atanh((r - 1) / (r + 1)) = 2 * sum x^(2i+1) / (2i+1)
  const x = fixed(ratio.sub(Fraction.of(1)).div(ratio.add(Fraction.of(1))));
  const x2 = mul(x, x);
  let term = x;
  let ln = 0n;
  for (let i = 0n; term !== 0n; i++) {
    ln += term / (2n * i + 1n);
    term = mul(term, x2);
  }
  ln *= 2n;
  const y = mul(ln, fixed(exponent));
  // exp y = sum y^i / i!
  let sum = SCALE;
  let t = SCALE;
  for (let i = 1n; t !== 0n; i++) {
    t = mul(t, y) / i;
    sum += t;
  }
  return Number((sum * 10n ** 30n) / SCALE) / 1e30;
}

/** Relative difference, with an absolute fallback when the expected value is 0. */
export function relativeError(actual: number, expected: number): number {
  return expected === 0 ? Math.abs(actual) : Math.abs(actual - expected) / Math.abs(expected);
}
