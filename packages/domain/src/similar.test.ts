import { describe, expect, it } from "vitest";
import type { Activity } from "./activities";
import { similarSessions } from "./similar";

const run = (id: string, day: string, extra: Partial<Activity> & { noDistance?: true } = {}): Activity => {
  const { noDistance, ...rest } = extra;
  const base: Activity = { id, source: "intervals", sport: "running", day: day as Activity["day"], durationSeconds: 3000, distanceMeters: 10_000, ...rest };
  if (noDistance === undefined) return base;
  return { id: base.id, source: base.source, sport: base.sport, day: base.day, durationSeconds: base.durationSeconds };
};

describe("similarSessions", () => {
  it("keeps the same sport within ten percent of the distance, and the chosen one", () => {
    const chosen = run("a", "2026-12-20");
    const r = similarSessions(chosen, [
      chosen,
      run("b", "2026-12-10", { distanceMeters: 10_900 }),
      run("c", "2026-12-11", { distanceMeters: 11_100 }),
      run("d", "2026-12-12", { sport: "cycling" }),
      run("e", "2026-12-13", { noDistance: true }),
      run("f", "2026-12-14", { sport: " Running ", distanceMeters: 9_000 }),
    ]);
    expect(r.basis).toBe("distance");
    expect(r.sessions.map((s) => s.id)).toEqual(["b", "f", "a"]);
    expect(r.sessions.find((s) => s.isChosen)?.id).toBe("a");
  });
  it("goes by duration when the chosen one has no distance, and never reads a missing distance as zero speed", () => {
    const chosen = run("a", "2026-12-20", { noDistance: true, durationSeconds: 2400 });
    const r = similarSessions(chosen, [chosen, run("b", "2026-12-01", { durationSeconds: 2500, noDistance: true }), run("c", "2026-12-02", { durationSeconds: 3000 })]);
    expect(r.basis).toBe("duration");
    expect(r.sessions.map((s) => s.id)).toEqual(["b", "a"]);
    expect(r.sessions[0]?.metersPerSecond).toBeUndefined();
  });
  it("computes speed from the recorded distance and time only, and caps the list to the closest in time", () => {
    const chosen = run("m", "2026-06-15");
    const others = Array.from({ length: 20 }, (_, i) => run(`s${String(i).padStart(2, "0")}`, `2026-06-${String(i + 1).padStart(2, "0")}`));
    const r = similarSessions(chosen, [chosen, ...others]);
    expect(r.sessions).toHaveLength(12);
    expect(r.truncated).toBe(true);
    expect(r.sessions.some((s) => s.id === "m")).toBe(true);
    expect(r.sessions[0]?.metersPerSecond).toBeCloseTo(10_000 / 3000, 12);
  });
});
