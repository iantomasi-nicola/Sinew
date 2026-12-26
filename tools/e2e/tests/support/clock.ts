/*
  The one clock of the e2e suite. Tests build their synthetic data from «today» (dayAt, weekDay, ...) and the app reads the same
  day, so both must agree, and a test must not depend on which weekday or day of the month it runs.

  E2E_TODAY=YYYY-MM-DD runs the whole suite as if today were that day (local noon): the browser's clock is moved there by
  support/test.ts and every helper below reads the same date. Unset, nothing is faked and today is the real today.

    E2E_TODAY=2026-11-29 E2E_PORT=5011 pnpm --filter @sinew/e2e test calendar-actions --trace off   # a Sunday
*/
const FIXED = process.env["E2E_TODAY"];

/** The day the suite runs on, as a Date (local noon when fixed, so a day shift never crosses midnight). */
export function today(): Date {
  if (FIXED === undefined) return new Date();
  const [y, m, d] = FIXED.split("-").map(Number);
  if (y === undefined || m === undefined || d === undefined || Number.isNaN(y + m + d)) throw new Error(`E2E_TODAY must be YYYY-MM-DD, got ${FIXED}`);
  return new Date(y, m - 1, d, 12, 0, 0);
}

/** The fixed instant to give the browser's clock, or null when the real one is used. */
export const fixedNow = (): Date | null => (FIXED === undefined ? null : today());

/** Milliseconds since the epoch on the suite's clock (what `Date.now()` is in the browser). */
export const nowMs = (): number => today().getTime();

/** The calendar day `offset` days from today in this machine's time zone, which is also the browser's (as the app reads it). */
export function dayAt(offset: number): string {
  const date = today();
  date.setDate(date.getDate() + offset);
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** 0 = Monday ... 6 = Sunday, for today. */
export const weekdayIndex = (): number => (today().getDay() + 6) % 7;

const STARTED_AT = Date.now();
/** The suite's clock as a running one: the fixed day's noon plus the real time elapsed since the suite started (what a fake server answers as «now», next to a browser clock that also keeps flowing). */
export const liveNowMs = (): number => (FIXED === undefined ? Date.now() : today().getTime() + (Date.now() - STARTED_AT));
