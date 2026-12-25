/**
 * The drawing of a recorded GPS track, on the device only: pure geometry, no map, no tiles, no service.
 * Latitude and longitude are projected equirectangularly around the track's own mean latitude (longitude scaled by its cosine),
 * which keeps shapes true at the size of a run or a ride; the track is fitted into a box keeping its aspect.
 * A point outside the real ranges or missing is a gap (the line breaks), never 0,0.
 */
export type GeoSeries = readonly (number | null)[];

export type RouteShape = Readonly<{
  /** Polylines in box units 0..width / 0..height, y downwards (north up). Each is one stretch without gaps. */
  lines: readonly (readonly (readonly [number, number])[])[];
  width: number;
  height: number;
  start: readonly [number, number] | null;
  end: readonly [number, number] | null;
  /** Points actually used (after dropping gaps). */
  points: number;
}>;

const valid = (lat: number | null | undefined, lng: number | null | undefined): lat is number =>
  lat !== null && lat !== undefined && lng !== null && lng !== undefined && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);

/** `maxPoints` caps the drawing by taking every n-th point (the first and last are always kept). */
export function routeShape(lat: GeoSeries, lng: GeoSeries, box: Readonly<{ width: number; height: number; pad?: number }>, maxPoints = 600): RouteShape | null {
  const empty = null;
  if (lat.length !== lng.length || lat.length < 2 || !(box.width > 0) || !(box.height > 0)) return empty;
  const pad = box.pad ?? 0;
  const step = Math.max(1, Math.ceil(lat.length / maxPoints));
  const pts: ({ x: number; y: number } | null)[] = [];
  let sumLat = 0;
  let n = 0;
  for (let i = 0; i < lat.length; i += 1) {
    if (i % step !== 0 && i !== lat.length - 1) continue;
    const a = lat[i];
    const o = lng[i];
    if (valid(a, o) && o !== null && o !== undefined) {
      sumLat += a;
      n += 1;
      pts.push({ x: o, y: a });
    } else pts.push(null);
  }
  if (n < 2) return empty;
  const cos = Math.cos(((sumLat / n) * Math.PI) / 180);
  const projected = pts.map((p) => (p === null ? null : { x: p.x * cos, y: -p.y }));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of projected) {
    if (p === null) continue;
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const innerW = box.width - 2 * pad;
  const innerH = box.height - 2 * pad;
  const scale = spanX === 0 && spanY === 0 ? 0 : Math.min(spanX === 0 ? Infinity : innerW / spanX, spanY === 0 ? Infinity : innerH / spanY);
  const offX = pad + (innerW - spanX * scale) / 2;
  const offY = pad + (innerH - spanY * scale) / 2;
  const map = (p: { x: number; y: number }): readonly [number, number] => [offX + (p.x - minX) * scale, offY + (p.y - minY) * scale];
  const lines: (readonly [number, number])[][] = [];
  let current: (readonly [number, number])[] = [];
  let first: readonly [number, number] | null = null;
  let last: readonly [number, number] | null = null;
  for (const p of projected) {
    if (p === null) {
      if (current.length > 0) lines.push(current);
      current = [];
      continue;
    }
    const m = map(p);
    current.push(m);
    first ??= m;
    last = m;
  }
  if (current.length > 0) lines.push(current);
  return { lines, width: box.width, height: box.height, start: first, end: last, points: n };
}

/** SVG path data of a shape; a one-point stretch is dropped (it has no length). */
export function routePath(shape: RouteShape): string {
  return shape.lines
    .filter((l) => l.length > 1)
    .map((l) => l.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`).join(""))
    .join("");
}
