/** Pure geometry for the charts: scales, ISO dates as day numbers, and path text. No Date, no randomness. */

export interface NiceScale {
  readonly min: number;
  readonly max: number;
  readonly ticks: readonly number[];
}

/** Round axis limits and tick values (1, 2 or 5 times a power of ten) that contain [min, max]. */
export function niceScale(min: number, max: number, count = 4): NiceScale {
  let low = min;
  let high = max;
  if (low === high) {
    const pad = low === 0 ? 1 : Math.abs(low) * 0.1;
    low -= pad;
    high += pad;
  }
  const rawStep = (high - low) / count;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const norm = rawStep / magnitude;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * magnitude;
  const decimals = Math.max(0, -Math.floor(Math.log10(step)));
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step);
  const ticks: number[] = [];
  for (let i = first; i <= last; i += 1) ticks.push(Number((i * step).toFixed(decimals)));
  return { min: ticks[0] ?? low, max: ticks[ticks.length - 1] ?? high, ticks };
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Days since 1970-01-01 for a calendar date `YYYY-MM-DD`, or `null` when it is not a real date. */
export function isoDayNumber(iso: string): number | null {
  const match = ISO_DAY.exec(iso);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const monthLength = [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (monthLength === undefined || day < 1 || day > monthLength) return null;
  // Days-from-civil: shift the year so that March is the first month.
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

/** A coordinate as short text: at most two decimals, never "-0". */
export function fmt(value: number): string {
  const rounded = Number(value.toFixed(2));
  return String(rounded === 0 ? 0 : rounded);
}

export interface Pt {
  readonly x: number;
  readonly y: number;
}

type Measured<T extends { readonly value: number | null }> = T & { readonly value: number };

function isMeasured<T extends { readonly value: number | null }>(item: T): item is Measured<T> {
  return item.value !== null;
}

/** Splits points into runs of consecutive measured values: a missing value ends a run, it is never drawn as 0. */
export function runsOf<T extends { readonly value: number | null }>(items: readonly T[]): Measured<T>[][] {
  const runs: Measured<T>[][] = [];
  let current: Measured<T>[] = [];
  for (const item of items) {
    if (isMeasured(item)) current.push(item);
    else {
      if (current.length > 0) runs.push(current);
      current = [];
    }
  }
  if (current.length > 0) runs.push(current);
  return runs;
}

export function linePath(points: readonly Pt[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${fmt(p.x)} ${fmt(p.y)}`).join(" ");
}

/** Indices at one constant step, at most `max`, always including the last: neighbours are never closer than the others (labels under bars). */
export function steppedIndices(length: number, max: number): number[] {
  const step = Math.max(1, Math.ceil(length / max));
  return Array.from({ length: Math.ceil(length / step) }, (_, i) => length - 1 - i * step).reverse();
}

/** Up to `max` evenly spread indices of `length` items, always including the first and the last. */
export function spreadIndices(length: number, max: number): number[] {
  if (length <= max) return Array.from({ length }, (_, i) => i);
  const picked = new Set<number>();
  for (let i = 0; i < max; i += 1) picked.add(Math.round((i * (length - 1)) / (max - 1)));
  return [...picked];
}

/** The index of the position nearest to `x` (positions in the same units), or `null` without positions. Ties go to the earlier one. */
export function nearestIndex(positions: readonly number[], x: number): number | null {
  let best: number | null = null;
  let gap = Infinity;
  positions.forEach((p, i) => {
    const d = Math.abs(p - x);
    if (d < gap) {
      gap = d;
      best = i;
    }
  });
  return best;
}

/** The next selected index for a key, or `undefined` when the key means nothing here. `null` clears the selection. Arrows start from the latest value. */
export function stepIndex(current: number | null, count: number, key: string): number | null | undefined {
  if (count === 0) return undefined;
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return current === null ? count - 1 : Math.min(count - 1, current + 1);
    case "ArrowLeft":
    case "ArrowDown":
      return current === null ? count - 1 : Math.max(0, current - 1);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "Escape":
      return null;
    default:
      return undefined;
  }
}
