/** Median of a non-empty list (the mean of the two middle values for an even count). */
export function median(values: readonly number[]): number {
  if (values.length === 0) throw new Error("median of an empty list");
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const high = sorted[middle] as number;
  return sorted.length % 2 === 1 ? high : ((sorted[middle - 1] as number) + high) / 2;
}

/**
 * Median of the runs that produced a score; a run without one (null) counts as a failure and the result is null
 * when fewer than half of the runs scored, so a broken page can never pass on the strength of one lucky run.
 */
export function medianScore(scores: readonly (number | null)[]): number | null {
  const valid = scores.filter((s): s is number => s !== null);
  return valid.length * 2 < scores.length || valid.length === 0 ? null : median(valid);
}
