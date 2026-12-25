import { describe, expect, it } from "vitest";
import { routePath, routeShape } from "./route";

describe("routeShape", () => {
  it("fits a track in the box keeping its aspect, north up", () => {
    // 1° of latitude north, 0 east at the equator: a vertical line.
    const s = routeShape([0.001, 0.002, 0.003], [10, 10, 10], { width: 100, height: 100, pad: 10 });
    expect(s).not.toBeNull();
    const line = s?.lines[0] ?? [];
    expect(line[0]?.[1]).toBeCloseTo(90, 9); // south end low
    expect(line[2]?.[1]).toBeCloseTo(10, 9); // north end high
    expect(line[0]?.[0]).toBeCloseTo(50, 9); // centred
  });
  it("scales longitude by the cosine of the mean latitude (independent calculation)", () => {
    const lat = 60;
    const s = routeShape([lat, lat], [0, 1], { width: 1000, height: 1000 });
    const [a, b] = s?.lines[0] ?? [];
    // Only x spans: it fills the width; the aspect is carried by the single span, so check against two points with both spans.
    expect(((b?.[0] ?? 0) - (a?.[0] ?? 0))).toBeCloseTo(1000, 9);
    const t = routeShape([60, 61], [0, 1], { width: 1000, height: 1000 });
    const p = t?.lines[0] ?? [];
    const dx = (p[1]?.[0] ?? 0) - (p[0]?.[0] ?? 0);
    const dy = (p[0]?.[1] ?? 0) - (p[1]?.[1] ?? 0);
    expect(dx / dy).toBeCloseTo(Math.cos((60.5 * Math.PI) / 180), 9);
  });
  it("breaks the line at gaps and at impossible points, never drawing 0,0", () => {
    const s = routeShape([45, 45.001, null, 45.002, 95, 45.004], [9, 9.001, null, 9.002, 9, 9.004], { width: 100, height: 100 });
    expect(s?.lines.map((l) => l.length)).toEqual([2, 1, 1]);
    expect(s?.points).toBe(4);
    expect(routePath(s as NonNullable<typeof s>).match(/M/g)).toHaveLength(1);
  });
  it("refuses a track that is too short or of unequal series", () => {
    expect(routeShape([1], [1], { width: 10, height: 10 })).toBeNull();
    expect(routeShape([1, 2], [1], { width: 10, height: 10 })).toBeNull();
    expect(routeShape([null, 45], [null, 9], { width: 10, height: 10 })).toBeNull();
  });
  it("caps the points and keeps the last one", () => {
    const lat = Array.from({ length: 5000 }, (_, i) => 45 + i * 1e-5);
    const lng = Array.from({ length: 5000 }, () => 9);
    const s = routeShape(lat, lng, { width: 100, height: 100 }, 500);
    expect((s?.points ?? 0) <= 501).toBe(true);
    expect(s?.end?.[1]).toBeCloseTo(0, 9);
  });
});
