/**
 * Reading a recorded session second by second (the streams of an activity). Pure arithmetic over series the caller already
 * validated: no physiology, no zones, no smoothing that changes what was recorded. A gap in a series is `null`, never 0.
 */
export type Series = readonly (number | null)[];

/** Mean of each of `maxPoints` equal buckets (ignoring gaps); a bucket with no value stays `null`. A short series is returned as it is. */
export function downsample(values: Series, maxPoints: number): Series {
  if (!Number.isInteger(maxPoints) || maxPoints < 1) return [];
  if (values.length <= maxPoints) return values;
  const out: (number | null)[] = [];
  for (let b = 0; b < maxPoints; b += 1) {
    const from = (b * values.length - ((b * values.length) % maxPoints)) / maxPoints;
    const to = ((b + 1) * values.length - (((b + 1) * values.length) % maxPoints)) / maxPoints;
    let sum = 0;
    let n = 0;
    for (let i = from; i < to; i += 1) {
      const v = values[i];
      if (v !== null && v !== undefined) {
        sum += v;
        n += 1;
      }
    }
    out.push(n === 0 ? null : sum / n);
  }
  return out;
}

/** Heart rate outside what a person can have (the activity schema's own 30..250) is a sensor gap, not a reading. */
export const cleanHeartRate = (series: Series): Series => series.map((v) => (v !== null && v >= 30 && v <= 250 ? v : null));

export type SeriesStats = Readonly<{ mean: number; max: number; min: number; samples: number }>;

export function seriesStats(series: Series): SeriesStats | null {
  let sum = 0;
  let n = 0;
  let max = -Infinity;
  let min = Infinity;
  for (const v of series) {
    if (v === null) continue;
    sum += v;
    n += 1;
    if (v > max) max = v;
    if (v < min) min = v;
  }
  return n === 0 ? null : { mean: sum / n, max, min, samples: n };
}

export type Split = Readonly<{ index: number; meters: number; seconds: number; secondsPerKm: number; partial: boolean }>;

/**
 * Splits of `splitMeters` (a kilometre by default) from the cumulative distance and time streams, interpolating linearly at each boundary.
 * The last split is `partial` when the session did not reach the next boundary. Needs both series of the same length with time rising;
 * a point with a gap in either is skipped. Returns [] when the data cannot make a split.
 */
export function splits(time: Series, distance: Series, splitMeters = 1000): readonly Split[] {
  if (time.length !== distance.length || !(splitMeters > 0)) return [];
  const points: { t: number; d: number }[] = [];
  for (let i = 0; i < time.length; i += 1) {
    const t = time[i];
    const d = distance[i];
    if (t === null || t === undefined || d === null || d === undefined) continue;
    const last = points[points.length - 1];
    if (last !== undefined && (t < last.t || d < last.d)) return [];
    points.push({ t, d });
  }
  if (points.length < 2) return [];
  const out: Split[] = [];
  let boundary = splitMeters;
  let previousTime = points[0]?.t ?? 0;
  let previousBoundaryDistance = points[0]?.d ?? 0;
  let cursor = 1;
  for (;;) {
    let crossed: number | null = null;
    while (cursor < points.length) {
      const a = points[cursor - 1];
      const b = points[cursor];
      if (a === undefined || b === undefined) break;
      if (b.d >= boundary && b.d > a.d) {
        crossed = a.t + ((boundary - a.d) / (b.d - a.d)) * (b.t - a.t);
        break;
      }
      cursor += 1;
    }
    if (crossed === null) break;
    const seconds = crossed - previousTime;
    out.push({ index: out.length + 1, meters: splitMeters, seconds, secondsPerKm: (seconds / splitMeters) * 1000, partial: false });
    previousTime = crossed;
    previousBoundaryDistance = boundary;
    boundary += splitMeters;
  }
  const end = points[points.length - 1];
  if (end !== undefined && end.d - previousBoundaryDistance >= splitMeters / 20 && end.t > previousTime) {
    const meters = end.d - previousBoundaryDistance;
    const seconds = end.t - previousTime;
    out.push({ index: out.length + 1, meters, seconds, secondsPerKm: (seconds / meters) * 1000, partial: true });
  }
  return out;
}
