/**
 * Waiting and randomness, injected: the engine never reads the system clock,
 * calls `setTimeout` or `Math.random`. The app passes browser-backed ones; the
 * tests pass a virtual clock, which makes every run reproducible.
 */
export interface SyncTiming {
  /** Resolve after `ms` milliseconds. */
  sleep(ms: number): Promise<void>;
  /** Settle with `work`, or with `{ done: false }` if `ms` pass first (the work is then abandoned, not cancelled). */
  withDeadline<T>(work: Promise<T>, ms: number): Promise<Deadline<T>>;
  /** Uniform in [0, 1), for the retry jitter. */
  random(): number;
}

export type Deadline<T> = { readonly done: true; readonly value: T } | { readonly done: false };

export interface RetryPolicy {
  /** Calls per request, the first included. */
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
}

/**
 * «Full jitter» exponential backoff: before retry `attempt` (1, 2, …) wait a
 * uniform time in [0, min(max, base·2^(attempt-1))), so devices that failed
 * together do not retry together.
 */
export function backoffDelay(policy: RetryPolicy, attempt: number, random: number): number {
  const ceiling = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** (attempt - 1));
  return Math.floor(random * ceiling);
}
