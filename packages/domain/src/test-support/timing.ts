/** `performance` exists in Node and in browsers; the domain's own typings (no DOM) do not declare it. Tests only. */
declare const performance: { now(): number };

/** Runs `work` and returns what it returned with the milliseconds it took. Scale tests only: never part of the domain. */
export function timed<T>(work: () => T): { value: T; ms: number } {
  const before = performance.now();
  const value = work();
  return { value, ms: performance.now() - before };
}
