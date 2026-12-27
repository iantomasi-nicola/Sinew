import { addDays, createMealLogEntry, createPlanItem, createPlannedWorkout, type IsoDate, type MealLogEntry, type PlanItem, type PlannedWorkout } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { day, must, qty, uuid } from "../../test-support/kitchen";
import type { Entry } from "../training/log";
import { keyTarget, swipeStep, buildMarks, checkinDue, firstOfMonth, monthGrid, mealState, parsePlace, shiftMonth, toSearch, weekDays, workoutState, type CalendarInput } from "./calendar";

const TODAY = day("2026-11-11");
const FOOD: PlanItem["ref"] = { kind: "food", foodId: uuid(1), quantity: qty(100, "g") };

const planned = (n: number, d: string): PlanItem => must(createPlanItem({ id: uuid(100 + n), day: day(d), slot: "lunch", ref: FOOD }));
const eaten = (n: number, d: string, plannedItemId?: string): MealLogEntry =>
  must(createMealLogEntry({ id: uuid(200 + n), day: day(d), slot: "lunch", ref: FOOD, ...(plannedItemId === undefined ? {} : { plannedItemId }) }));
const workout = (n: number, d: string, startTime?: string): PlannedWorkout =>
  must(createPlannedWorkout({ id: uuid(300 + n), day: day(d), title: "Easy run", sport: "running", script: "", source: "local", sync: "local-only", ...(startTime === undefined ? {} : { startTime }) }));
const did = (id: string, d: string): Entry => ({ kind: "activity", id, day: day(d), minute: 480, sport: "running", source: "manual", seconds: 1800, meters: undefined });

const input = (over: Partial<CalendarInput> = {}): CalendarInput => ({ plan: [], log: [], workouts: [], done: [], skipped: new Set(), checkedIn: new Set(), ...over });

describe("states", () => {
  it("meals: none is not zero, and the three states follow eaten/planned", () => {
    expect(mealState(0, 0, 0)).toBe("none");
    expect(mealState(0, 0, 2)).toBe("logged");
    expect(mealState(3, 0, 0)).toBe("planned");
    expect(mealState(3, 1, 0)).toBe("partial");
    expect(mealState(3, 3, 1)).toBe("done");
  });
  it("workouts: covered one by one; a plan nobody covered is missed only after the day", () => {
    expect(workoutState(1, 0, 0, day("2026-11-12"), TODAY)).toBe("planned");
    expect(workoutState(1, 0, 0, TODAY, TODAY)).toBe("planned");
    expect(workoutState(1, 0, 0, day("2026-11-10"), TODAY)).toBe("missed");
    expect(workoutState(1, 0, 1, day("2026-11-10"), TODAY)).toBe("missed");
    expect(workoutState(1, 1, 0, day("2026-11-10"), TODAY)).toBe("done");
    expect(workoutState(2, 1, 0, day("2026-11-10"), TODAY)).toBe("partial");
    expect(workoutState(2, 1, 0, day("2026-11-12"), TODAY)).toBe("partial");
    expect(workoutState(0, 0, 1, day("2026-11-10"), TODAY)).toBe("extra");
    expect(workoutState(0, 0, 0, day("2026-11-10"), TODAY)).toBe("none");
  });
});

describe("buildMarks", () => {
  it("counts planned and eaten meals, the off-plan ones apart", () => {
    const plan = [planned(1, "2026-11-10"), planned(2, "2026-11-10"), planned(3, "2026-11-10")];
    const log = [eaten(1, "2026-11-10", plan[0]?.id), eaten(2, "2026-11-10", plan[1]?.id), eaten(3, "2026-11-10")];
    const marks = buildMarks([day("2026-11-10")], input({ plan, log }), TODAY).get(day("2026-11-10"));
    expect(marks?.meals).toEqual({ planned: 3, eaten: 2, extra: 1, state: "partial" });
  });
  it("a log entry that points to a plan item of another day is off-plan here", () => {
    const plan = [planned(1, "2026-11-09")];
    const log = [eaten(1, "2026-11-10", plan[0]?.id)];
    const marks = buildMarks([day("2026-11-09"), day("2026-11-10")], input({ plan, log }), TODAY);
    expect(marks.get(day("2026-11-09"))?.meals.state).toBe("planned");
    expect(marks.get(day("2026-11-10"))?.meals).toEqual({ planned: 0, eaten: 0, extra: 1, state: "logged" });
  });
  it("workouts are sorted by time, the skip is carried, an empty day has nothing", () => {
    const marks = buildMarks(
      [day("2026-11-10"), day("2026-11-29"), day("2026-11-30")],
      input({ workouts: [workout(1, "2026-11-10", "18:00"), workout(2, "2026-11-10", "07:30")], done: [did("a", "2026-11-10")], skipped: new Set([day("2026-11-30")]) }),
      TODAY,
    );
    const tenth = marks.get(day("2026-11-10"));
    expect(tenth?.workouts.planned.map((w) => w.startTime)).toEqual(["07:30", "18:00"]);
    expect(tenth?.workouts.state).toBe("partial"); // two planned, one done: the day is no longer simply «done»
    expect(marks.get(day("2026-11-30"))?.skipped).toBe(true);
    expect(marks.get(day("2026-11-29"))?.skipped).toBe(false);
  });
});

describe("buildMarks: workouts paired one by one", () => {
  const D = day("2026-11-10");
  it("two runs planned and one run done: the day is partial, the covered one is the closest in time", () => {
    const marks = buildMarks([D], input({ workouts: [workout(1, "2026-11-10", "07:00"), workout(2, "2026-11-10", "19:00")], done: [{ ...did("a", "2026-11-10"), minute: 18 * 60 }] }), TODAY).get(D);
    expect(marks?.workouts.state).toBe("partial");
    expect(marks?.workouts.pairs.map((p) => p.done?.id ?? null)).toEqual([null, "a"]);
    expect(marks?.workouts.extra).toEqual([]);
  });
  it("an activity of another sport does not cover a planned run: the plan is missed and the activity is off-programme", () => {
    const swim: Entry = { kind: "activity", id: "s", day: day("2026-11-10"), minute: 480, sport: "swimming", source: "manual", seconds: 1800, meters: undefined };
    const marks = buildMarks([D], input({ workouts: [workout(1, "2026-11-10")], done: [swim] }), TODAY).get(D);
    expect(marks?.workouts.state).toBe("missed");
    expect(marks?.workouts.extra.map((e) => e.id)).toEqual(["s"]);
    expect(marks?.workouts.done).toHaveLength(1);
  });
});

describe("check-in marks", () => {
  const due = (offset: number, over: Partial<CalendarInput> = {}): boolean => {
    const d = addDays(TODAY, offset);
    const marks = buildMarks([d], input(over), TODAY).get(d);
    return marks === undefined ? false : checkinDue(marks, TODAY);
  };
  it("carries the day with a weigh-in or wellness record as done", () => {
    const d = day("2026-11-09");
    expect(buildMarks([d], input({ checkedIn: new Set([d]) }), TODAY).get(d)?.checkedIn).toBe(true);
    expect(buildMarks([d], input(), TODAY).get(d)?.checkedIn).toBe(false);
  });
  it("is due for today and the two days before, never for the future, older days, done days or declared skips", () => {
    expect(due(0)).toBe(true);
    expect(due(-2)).toBe(true);
    expect(due(-3)).toBe(false);
    expect(due(1)).toBe(false);
    expect(due(0, { checkedIn: new Set([TODAY]) })).toBe(false);
    expect(due(-1, { skipped: new Set([addDays(TODAY, -1)]) })).toBe(false);
  });
});

describe("grid", () => {
  it("November 2026 starts on a Sunday: six Monday-first rows from 26 Oct to 6 Dec", () => {
    const rows = monthGrid(day("2026-11-17"));
    expect(rows).toHaveLength(6);
    expect(rows[0]?.[0]).toBe("2026-10-26");
    expect(rows[0]?.[6]).toBe("2026-11-01");
    expect(rows[5]?.[6]).toBe("2026-12-06");
  });
  it("February 2027 starts on a Monday and has exactly four rows", () => {
    const rows = monthGrid(day("2027-02-10"));
    expect(rows).toHaveLength(4);
    expect(rows[0]?.[0]).toBe("2027-02-01");
    expect(rows[3]?.[6]).toBe("2027-02-28");
  });
  it("shifts months across the year edge and leap days", () => {
    expect(shiftMonth(day("2026-12-31"), 1)).toBe("2027-01-01");
    expect(shiftMonth(day("2027-01-15"), -1)).toBe("2026-12-01");
    expect(shiftMonth(day("2026-11-11"), -12)).toBe("2025-11-01");
    expect(firstOfMonth(day("2028-02-29"))).toBe("2028-02-01");
    expect(monthGrid(day("2028-02-10")).flat()).toContain("2028-02-29");
  });
  it("a week runs Monday to Sunday", () => {
    const days: readonly IsoDate[] = weekDays(day("2026-11-29"));
    expect(days[0]).toBe("2026-11-23");
    expect(days[6]).toBe("2026-11-29");
  });
});

describe("url", () => {
  it("reads tolerantly and leaves the defaults out", () => {
    expect(parsePlace(new URLSearchParams("view=zzz&date=2026-02-30&day=oops"), TODAY)).toEqual({ view: "month", date: TODAY, day: null, shift: false });
    const place = parsePlace(new URLSearchParams("view=week&date=2026-11-23&day=2026-11-29"), TODAY);
    expect(place).toEqual({ view: "week", date: "2026-11-23", day: "2026-11-29", shift: false });
    expect(parsePlace(new URLSearchParams("day=2026-11-29&act=shift"), TODAY).shift).toBe(true);
    expect(parsePlace(new URLSearchParams("act=shift"), TODAY).shift).toBe(false);
    expect(toSearch(place, TODAY)).toBe("?view=week&date=2026-11-23&day=2026-11-29");
    expect(toSearch({ view: "month", date: TODAY, day: null }, TODAY)).toBe("");
  });
});

describe("keys and swipes (SNW-974)", () => {
  it("moves by day, week and month, landing on the last day when the month is shorter", () => {
    expect(keyTarget("ArrowRight", day("2026-12-31"), "month")).toBe("2027-01-01");
    expect(keyTarget("ArrowUp", day("2026-12-03"), "month")).toBe("2026-11-26");
    expect(keyTarget("PageDown", day("2026-01-31"), "month")).toBe("2026-02-28");
    expect(keyTarget("PageUp", day("2026-03-15"), "month")).toBe("2026-02-15");
    expect(keyTarget("PageDown", day("2026-12-31"), "month")).toBe("2027-01-31");
    expect(keyTarget("PageDown", day("2026-12-31"), "week")).toBe("2027-01-07");
    expect(keyTarget("a", day("2026-12-31"), "month")).toBeNull();
  });

  it("reads a swipe only when long enough and mostly horizontal", () => {
    expect(swipeStep(-90, 10)).toBe(1);
    expect(swipeStep(90, -10)).toBe(-1);
    expect(swipeStep(-40, 0)).toBeNull();
    expect(swipeStep(-90, 80)).toBeNull();
  });
});
