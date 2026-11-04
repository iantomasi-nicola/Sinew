import { describe, expect, it } from "vitest";
import { isIsoDate } from "./calendar";
import { createRaceGoal, type RaceGoalInput } from "./racegoal";

const day = "2026-11-29";
if (!isIsoDate(day)) throw new Error("fixture day");
const base: RaceGoalInput = { id: "r1", name: "  StraMilano Sotto Zero ", day, distanceMeters: 10000 };

describe("createRaceGoal", () => {
  it("accepts a race, trims the name and leaves the target unknown", () => {
    expect(createRaceGoal(base)).toEqual({ ok: true, value: { id: "r1", name: "StraMilano Sotto Zero", day, distanceMeters: 10000 } });
  });
  it("keeps a target time", () => {
    const made = createRaceGoal({ ...base, targetSeconds: 2700 });
    expect(made.ok && made.value.targetSeconds).toBe(2700);
  });
  it("refuses bad fields with a precise code", () => {
    expect(createRaceGoal({ ...base, id: " " })).toEqual({ ok: false, error: "invalid-id" });
    expect(createRaceGoal({ ...base, name: "" })).toEqual({ ok: false, error: "invalid-name" });
    expect(createRaceGoal({ ...base, day: "2026-02-30" as never })).toEqual({ ok: false, error: "invalid-day" });
    expect(createRaceGoal({ ...base, distanceMeters: 0 })).toEqual({ ok: false, error: "invalid-distance" });
    expect(createRaceGoal({ ...base, distanceMeters: 200000 })).toEqual({ ok: false, error: "invalid-distance" });
    expect(createRaceGoal({ ...base, targetSeconds: 0 })).toEqual({ ok: false, error: "invalid-target" });
    expect(createRaceGoal({ ...base, targetSeconds: Number.NaN })).toEqual({ ok: false, error: "invalid-target" });
  });
});
