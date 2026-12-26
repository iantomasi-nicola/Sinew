import { describe, expect, it } from "vitest";
import type { IsoDate } from "./calendar";
import { createDailySteps, preferredSteps } from "./dailysteps";

const day = (s: string): IsoDate => s as IsoDate;
const make = (id: string, d: string, steps: number, source?: "intervals" | "user") => {
  const r = createDailySteps({ id, day: day(d), steps, ...(source === undefined ? {} : { source }) });
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

describe("daily steps source (SNW-660)", () => {
  it("defaults to intervals and accepts a typed total", () => {
    expect(make("a", "2026-03-01", 5000).source).toBe("intervals");
    expect(make("b", "2026-03-01", 5000, "user")).toMatchObject({ source: "user", provenance: "measured", scope: "whole-day" });
  });

  it("refuses an unknown source and zero steps", () => {
    expect(createDailySteps({ id: "a", day: day("2026-03-01"), steps: 10, source: "x" as "user" })).toEqual({ ok: false, error: "invalid-source" });
    expect(createDailySteps({ id: "a", day: day("2026-03-01"), steps: 0, source: "user" })).toEqual({ ok: false, error: "invalid-steps" });
  });

  it("one total per day: the device wins over a typed one, whatever the order", () => {
    const typed = make("t", "2026-03-01", 4000, "user");
    const device = make("d", "2026-03-01", 9000);
    const other = make("o", "2026-03-02", 3000, "user");
    expect(preferredSteps([typed, device, other]).get(day("2026-03-01"))?.id).toBe("d");
    expect(preferredSteps([device, typed, other]).get(day("2026-03-01"))?.id).toBe("d");
    expect(preferredSteps([typed, device, other]).get(day("2026-03-02"))?.steps).toBe(3000);
  });
});
