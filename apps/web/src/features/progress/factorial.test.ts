import { createActivity, createDailySteps, createFood, createMealLogEntry, createQuantity, type Activity, type ActivityInput, type DailySteps, type Food, type IsoDate, type MealLogEntry, type WorkoutSession } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { compendiumSport, factorialEnergy, sessionKind, type FactorialInput } from "./factorial";

const TODAY = "2026-11-10" as IsoDate;
const RMR = 1881.963; // registry vector SCI-EN-01: male, 72 kg, 1.78 m, 30 y
const W = 72;

function activity(input: Partial<ActivityInput> & Pick<ActivityInput, "id" | "day" | "sport" | "durationSeconds">): Activity {
  const made = createActivity({ source: "intervals", ...input });
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

function steps(day: IsoDate, count: number): DailySteps {
  const made = createDailySteps({ id: `s-${day}`, day, steps: count });
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

function liveSession(id: string, startLocal: Date, minutes: number): WorkoutSession {
  const start = startLocal.getTime();
  const seconds = minutes * 60;
  return {
    id,
    startedAtMs: start,
    finishedAtMs: start + seconds * 1000,
    activeSeconds: seconds,
    totalSeconds: seconds,
    pausedSeconds: 0,
    restSeconds: 0,
    pauses: [],
    closeReason: "completed",
    sets: [],
    counts: { done: 0, skipped: 0, partial: 0, notDone: 0 },
  };
}

const rice: Food = (() => {
  const made = createFood({ id: "rice", name: "rice", basis: "g", per100: { kcal: 400 }, source: "user" });
  if (!made.ok) throw new Error(made.error);
  return made.value;
})();

function ate(day: IsoDate, grams: number): MealLogEntry {
  const q = createQuantity(grams, "g");
  if (!q.ok) throw new Error(q.error);
  const made = createMealLogEntry({ id: `m-${day}`, day, slot: "lunch", ref: { kind: "food", foodId: "rice", quantity: q.value } });
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

const base: FactorialInput = {
  switches: { factorial: true, runningModel: true, compendium: true },
  rmrKcalPerDay: RMR,
  weightKg: W,
  activities: [],
  sessions: [],
  steps: [],
  meals: [],
  foods: new Map([["rice", rice]]),
  recipes: new Map(),
  today: TODAY,
};

// Day A (9 Nov): 15 000 steps, a 10 km run in 50 min seen by the watch AND by intervals.icu (one session), no diary.
const DAY_A = "2026-11-09" as IsoDate;
// Day B (8 Nov): 8 000 steps, a strength session with no kcal (watch) and the same session live in Sinew, plus another live session; 2800 kcal eaten.
const DAY_B = "2026-11-08" as IsoDate;

const scenario: FactorialInput = {
  ...base,
  activities: [
    activity({ id: "run-icu", day: DAY_A, sport: "running", startMinute: 420, durationSeconds: 3000, distanceMeters: 10000, energyKcal: 700 }),
    activity({ id: "run-watch", source: "watch", day: DAY_A, sport: "running", startMinute: 421, durationSeconds: 2990, distanceMeters: 10000, energyKcal: 650 }),
    activity({ id: "gym", source: "watch", day: DAY_B, sport: "strength", startMinute: 1080, durationSeconds: 3600 }),
    // Outside the 7 complete days: today and 8 days ago are not averaged.
    activity({ id: "today-run", day: TODAY, sport: "running", startMinute: 420, durationSeconds: 3000, distanceMeters: 10000 }),
  ],
  sessions: [liveSession("live-gym", new Date(2026, 10, 8, 18, 5), 55), liveSession("live-other", new Date(2026, 10, 8, 7, 0), 30)],
  steps: [steps(DAY_A, 15000), steps(DAY_B, 8000), steps(TODAY, 12000), steps("2026-11-02" as IsoDate, 9000)],
  meals: [ate(DAY_B, 700)],
};

describe("live sessions with a sport (SNW-1090)", () => {
  // Day B of the scenario: the 30 min live session at 07:00 has no recording covering it. Before 1090 it carried no sport, so it was not counted.
  const withSport = (sport: string | undefined): FactorialInput => ({
    ...scenario,
    sessions: scenario.sessions.map((s) => (s.id === "live-other" && sport !== undefined ? { ...s, sport } : s)),
  });

  it("a strength session counts with code 02054 for its active time, net of the resting hour; before, it was not counted", () => {
    const before = factorialEnergy(withSport(undefined));
    const after = factorialEnergy(withSport("strength"));
    if (before.status !== "ok" || after.status !== "ok") throw new Error("not ok");
    // 3.5 MET * 72 kg * 0.5 h - RMR/24 * 0.5 h, over the two days that have steps.
    const liveNet = 3.5 * 72 * 0.5 - (RMR / 24) * 0.5;
    expect(liveNet).toBeCloseTo(86.7924375, 6);
    expect(after.sessions).toEqual({ runningModel: 1, device: 0, compendium: 2, uncounted: 0 });
    expect(before.sessions.uncounted).toBe(1);
    expect(after.eat - before.eat).toBeCloseTo(liveNet / 2, 9);
    expect(after.codes).toEqual([{ code: "02054", met: 3.5, sessions: 2 }]);
    // As for the watch's gym session, a strength session removes no steps from the day: NEAT is the same before and after.
    expect(after.neat).toBeCloseTo(before.neat, 9);
  });

  it("a sport the table does not know is still said, not guessed", () => {
    const r = factorialEnergy(withSport("underwater-basket-weaving"));
    if (r.status !== "ok") throw new Error(r.status);
    expect(r.sessions.uncounted).toBe(1);
  });

  it("a live session that a recording already covers is not counted twice", () => {
    const r = factorialEnergy({ ...scenario, sessions: scenario.sessions.map((s) => (s.id === "live-gym" ? { ...s, sport: "strength" } : s)) });
    if (r.status !== "ok") throw new Error(r.status);
    expect(r.sessions.compendium).toBe(1);
  });
});

describe("factorialEnergy (SCI-EN-06 factorial, SCI-EN-04/05/07)", () => {
  it("matches a hand calculation over two days, counting the run once and its steps once", () => {
    const r = factorialEnergy(scenario);
    if (r.status !== "ok") throw new Error(r.status);
    // Day A by hand. Run: 0.179 mL/kg/m * 10000 m * 72 kg / 210 mL per kcal = 613.714286 kcal (net).
    const runNet = (0.179 * 10000 * 72) / 210;
    // The watch recording wins (source priority) and lasts 2990 s: its steps are 2990/60 min * 180 = 8970.
    // Walking left: 6030 steps = 60.3 min at 3 MET: 217.08 kcal gross, minus RMR/1440 * 60.3.
    const neatA = (3 * 72 * 60.3) / 60 - (RMR / 1440) * 60.3;
    // No diary: TDEE = (RMR + NEAT + EAT) / 0.9, TEF = 10% of it.
    const tdeeA = (RMR + neatA + runNet) / 0.9;
    // Day B. The strength session has no kcal: Compendium 2024 code 02054 (3.5 MET) for 60 min, net of the resting hour.
    // It removes no steps: its 8000 steps all stay, 80 min walking.
    const gymNet = 3.5 * 72 * 1 - RMR / 24;
    const neatB = (3 * 72 * 80) / 60 - (RMR / 1440) * 80;
    const tdeeB = RMR + neatB + gymNet + 0.1 * 2800;
    expect(gymNet).toBeCloseTo(173.584875, 9);
    expect(r.days).toBe(2);
    expect(r.eat).toBeCloseTo((runNet + gymNet) / 2, 9);
    expect(r.neat).toBeCloseTo((neatA + neatB) / 2, 9);
    expect(r.tef).toBeCloseTo((0.1 * tdeeA + 280) / 2, 9);
    expect(r.tdee).toBeCloseTo((tdeeA + tdeeB) / 2, 9);
    // The numbers as written in the registry vector.
    expect(tdeeA).toBeCloseTo(2926.6112, 3);
    expect(tdeeB).toBeCloseTo(2518.9944, 3);
    // One run (model), the watch gym session from the Compendium, the second live session uncounted; the live gym session is the watch one.
    expect(r.sessions).toEqual({ runningModel: 1, device: 0, compendium: 1, uncounted: 1 });
    expect(r.codes).toEqual([{ code: "02054", met: 3.5, sessions: 1 }]);
    // Effort unknown: the lightest strength code is 02054 itself, the hardest 02050 (6.0 MET), 2.5 MET * 72 kg * 1 h more on day B.
    expect(r.effortRange?.low).toBeCloseTo(r.eat, 9);
    expect(r.effortRange?.high).toBeCloseTo(r.eat + (2.5 * 72) / 2, 9);
  });

  it("before the Compendium table (switch off): the same strength session is not counted, as on 11/11/2026", () => {
    const r = factorialEnergy({ ...scenario, switches: { factorial: true, runningModel: true, compendium: false } });
    if (r.status !== "ok") throw new Error(r.status);
    const runNet = (0.179 * 10000 * 72) / 210;
    expect(r.eat).toBeCloseTo(runNet / 2, 9);
    expect(r.sessions).toEqual({ runningModel: 1, device: 0, compendium: 0, uncounted: 2 });
    expect(r.codes).toEqual([]);
    expect(r.effortRange).toBeNull();
  });

  it("a ride and a swim with distance take the code of their speed; the watch kcal, when present, win over the table", () => {
    const r = factorialEnergy({
      ...base,
      activities: [
        // 25 km in 60 min = 15.5 mph → 01040 (10.0 MET); 2000 m in 40 min = 54.7 yd/min → 18290 (8.0 MET).
        activity({ id: "ride", day: DAY_A, sport: "cycling", startMinute: 420, durationSeconds: 3600, distanceMeters: 25000 }),
        activity({ id: "swim", day: DAY_A, sport: "swimming", startMinute: 1000, durationSeconds: 2400, distanceMeters: 2000 }),
        activity({ id: "row", day: DAY_A, sport: "rowing", startMinute: 1200, durationSeconds: 1800, energyKcal: 300 }),
      ],
      steps: [steps(DAY_A, 10000)],
    });
    if (r.status !== "ok") throw new Error(r.status);
    const ride = 10 * 72 * 1 - RMR / 24;
    const swim = 8 * 72 * (40 / 60) - (RMR / 24) * (40 / 60);
    const row = 300 - (RMR / 1440) * 30;
    expect(r.eat).toBeCloseTo(ride + swim + row, 9);
    expect(r.sessions).toEqual({ runningModel: 0, device: 1, compendium: 2, uncounted: 0 });
    expect(r.codes.map((c) => c.code)).toEqual(["01040", "18290"]);
    // Both speeds are known: no effort range.
    expect(r.effortRange).toBeNull();
  });

  it("the sum of the components is the need: RMR + TEF + NEAT + EAT", () => {
    const r = factorialEnergy(scenario);
    if (r.status !== "ok") throw new Error(r.status);
    expect(r.tdee).toBeCloseTo(RMR + r.tef + r.neat + r.eat, 9);
  });

  it("uses the watch kcal when the running model cannot apply, made net of the resting minutes", () => {
    const r = factorialEnergy({
      ...base,
      activities: [activity({ id: "trail", day: DAY_A, sport: "running", startMinute: 420, durationSeconds: 3600, distanceMeters: 6000, energyKcal: 600 })],
      steps: [steps(DAY_A, 15000)],
    });
    if (r.status !== "ok") throw new Error(r.status);
    expect(r.sessions).toEqual({ runningModel: 0, device: 1, compendium: 0, uncounted: 0 });
    expect(r.eat).toBeCloseTo(600 - (RMR / 1440) * 60, 9);
  });

  it("with the running model switched off, the same run falls back to the watch", () => {
    const r = factorialEnergy({ ...scenario, switches: { factorial: true, runningModel: false, compendium: true } });
    if (r.status !== "ok") throw new Error(r.status);
    expect(r.sessions.runningModel).toBe(0);
    expect(r.sessions.device).toBe(1);
  });

  it("says what is missing instead of guessing", () => {
    expect(factorialEnergy({ ...scenario, switches: { factorial: false, runningModel: true, compendium: true } }).status).toBe("disabled");
    expect(factorialEnergy({ ...scenario, rmrKcalPerDay: null }).status).toBe("no-rmr");
    expect(factorialEnergy({ ...scenario, steps: [steps(TODAY, 5000)] }).status).toBe("no-steps");
  });

  it("keeps the day when its meal points to a food that is gone: only the thermic effect of food is left unknown (SNW-316)", () => {
    expect(factorialEnergy({ ...scenario, meals: [ate(DAY_B, 100)], foods: new Map() }).status).toBe("ok");
  });

  it("maps sports to the kinds of the registry", () => {
    expect(sessionKind("running")).toBe("running");
    expect(sessionKind(" Walking ")).toBe("on-foot");
    expect(sessionKind("hiking")).toBe("on-foot");
    expect(sessionKind("strength")).toBe("other");
    expect(sessionKind("calisthenics")).toBe("other");
    expect(sessionKind("cycling")).toBe("other");
    expect(compendiumSport(" Strength ")).toBe("strength");
    expect(compendiumSport("calisthenics")).toBe("calisthenics");
    expect(compendiumSport("running")).toBeUndefined();
    expect(compendiumSport("Yoga")).toBeUndefined();
  });
});
