import { describe, expect, it } from "vitest";
import { createRaceGoal, isIsoDate } from "@sinew/domain";
import { raceGoalFromData, raceGoalToData } from "./race-records";
import { validateRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { stamp, uuid } from "./test-support/fixtures";

const day = "2026-11-29";
const made = (target?: number) => {
  if (!isIsoDate(day)) throw new Error("day");
  const r = createRaceGoal({ id: uuid(1), name: "StraMilano Sotto Zero", day, distanceMeters: 10000, ...(target === undefined ? {} : { targetSeconds: target }) });
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

describe("race goal bridge", () => {
  it("round-trips through JSON with and without a target", () => {
    for (const r of [made(), made(2700)]) expect(raceGoalFromData(JSON.parse(JSON.stringify(raceGoalToData(r))))).toEqual({ ok: true, value: r });
  });
  it("ignores unknown fields and refuses bad rows with a one-line error", () => {
    expect(raceGoalFromData({ ...(raceGoalToData(made()) as object), future: 1 }).ok).toBe(true);
    expect(raceGoalFromData({ id: uuid(1), name: "x", day: "2026-13-01", distanceMeters: 10000 }).ok).toBe(false);
    expect(raceGoalFromData({ id: uuid(1), name: "x", day, distanceMeters: 5 }).ok).toBe(false);
    expect(raceGoalFromData(null).ok).toBe(false);
  });
  it("is a registered synced collection", () => {
    const good = { collection: "race_goals", id: uuid(1), data: raceGoalToData(made(2700)), hlc: stamp(1), deleted: false };
    expect(validateRecord(good, ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord({ ...good, data: { id: uuid(1) } }, ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
  });
});
