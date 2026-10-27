/** Ordinary least squares of y on x. */
export interface Ols {
  readonly n: number;
  readonly slope: number;
  readonly intercept: number;
  /** Sum of squared deviations of x. */
  readonly sxx: number;
  /** Residual sum of squares. */
  readonly ssr: number;
  readonly rSquared: number;
}

/** Computed on centred data for numerical stability. Null unless the lengths match and x has two distinct values. */
export function ols(xs: readonly number[], ys: readonly number[]): Ols | null {
  const n = xs.length;
  if (n < 2 || ys.length !== n) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = (xs[i] as number) - mx;
    const dy = (ys[i] as number) - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const ssr = Math.max(0, syy - slope * sxy);
  return { n, slope, intercept: my - slope * mx, sxx, ssr, rSquared: syy === 0 ? 1 : 1 - ssr / syy };
}
