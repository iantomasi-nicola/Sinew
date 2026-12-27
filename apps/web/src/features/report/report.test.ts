import { createActivity, createPlannedWorkout, type PlannedWorkout, createDailyWellness, createFood, createHealthMeasure, createMealLogEntry, createMoney, createQuantity, createWeighIn, type Activity, type DailyWellness, type Food, type IsoDate, type MealLogEntry, type Money, type StockMovement, type WeighIn } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { buildWeekReport, isEmptyWeek, type ReportInput } from "./report";

// Week of Monday 2 Nov 2026 to Sunday 8 Nov; "today" is Thursday 5 Nov, so four days have started.
const D = (n: number): IsoDate => `2026-11-0${n}` as IsoDate;
const TODAY = D(5);

let n = 0;
const unwrap = <T,>(r: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!r.ok) throw new Error(String(r.error));
  return r.value;
};
const food = (id: string, kcal: number | null, protein: number | null): Food => unwrap(createFood({ id, name: id, basis: "g", per100: { kcal, protein }, source: "user" }));
const ate = (day: IsoDate, foodId: string, grams: number, plannedItemId?: string): MealLogEntry =>
  unwrap(createMealLogEntry({ id: `m${++n}`, day, slot: "lunch", ref: { kind: "food", foodId, quantity: unwrap(createQuantity(grams, "g")) }, ...(plannedItemId === undefined ? {} : { plannedItemId }) }));
const weigh = (day: IsoDate, weightKg: number): WeighIn => unwrap(createWeighIn({ id: `w${++n}`, day, weightKg, source: "manual" }));
const run = (day: IsoDate, seconds: number, meters?: number): Activity =>
  unwrap(createActivity({ id: `a${++n}`, source: "manual", sport: "run", day, durationSeconds: seconds, ...(meters === undefined ? {} : { distanceMeters: meters }) }));
const eur = (minor: number): Money => unwrap(createMoney(minor, "EUR"));
const buy = (day: IsoDate, paid?: number): StockMovement => ({ id: `s${++n}`, foodId: "rice", day, kind: "purchase", quantity: unwrap(createQuantity(500, "g")), ...(paid === undefined ? {} : { paid: eur(paid) }) });
const sleep = (day: IsoDate, minutes: number, source: "user" | "device"): DailyWellness => unwrap(createDailyWellness({ id: `d${++n}`, day, sleepMinutes: { value: minutes, source } }));

const FOODS = new Map([["rice", food("rice", 400, 8)], ["mystery", food("mystery", null, null)]]);

const base: ReportInput = {
  week: D(3),
  today: TODAY,
  meals: [],
  foods: FOODS,
  recipes: new Map(),
  skippedDays: new Set(),
  limits: null,
  weighIns: [],
  wellness: [],
  sessions: [],
  activities: [],
  planned: [],
  records: [],
  dismissed: [],
  movements: [],
  extraPurchases: [],
  health: [],
  photoDays: [],
};

describe("buildWeekReport: measured health", () => {
  it("counts the measures of the week and shows the latest as typed; a week with none has no card", () => {
    const pressure = (id: string, day: string, systolic: number, time?: string) => unwrap(createHealthMeasure({ id, day: day as IsoDate, kind: "pressure", systolic, diastolic: 78, ...(time === undefined ? {} : { time }) }));
    const labs = unwrap(createHealthMeasure({ id: "l", day: D(4), kind: "labs", results: [{ name: "TSH", value: 1.8, unit: "mU/L" }, { name: "PCR", value: 0.5, bound: "below", unit: "mg/L" }] }));
    const health = [pressure("a", "2026-11-03", 130, "21:00"), pressure("b", "2026-11-03", 118, "07:00"), pressure("c", "2026-11-01", 140), labs];
    const r = buildWeekReport({ ...base, health });
    expect(r.health).toMatchObject({ pressure: { count: 2, last: { systolic: 130 } }, glucose: null, labs: { count: 1, results: 2 } });
    expect(isEmptyWeek(r)).toBe(false);
    expect(buildWeekReport(base).health).toBeNull();
  });
});

describe("buildWeekReport", () => {
  it("takes the Monday-to-Sunday week of any day and counts only the days that have started", () => {
    const r = buildWeekReport(base);
    expect([r.monday, r.sunday, r.current, r.elapsed]).toEqual([D(2), D(8), true, 4]);
    expect(buildWeekReport({ ...base, week: "2026-11-09" as IsoDate }).nutrition.status).toBe("future");
  });

  it("averages what was eaten over the logged days, never over the days nobody recorded", () => {
    // Mon: 200 g rice = 800 kcal, 16 g protein. Tue: 100 g + 50 g = 600 kcal, 12 g protein. Wed nothing; Thu declared «I record nothing».
    const meals = [ate(D(2), "rice", 200, "p1"), ate(D(3), "rice", 100), ate(D(3), "rice", 50)];
    const r = buildWeekReport({ ...base, meals, skippedDays: new Set([D(5)]), limits: { kcal: { max: 2000 } } });
    if (r.nutrition.status !== "ready") throw new Error(r.nutrition.status);
    const kcal = r.nutrition.rows.find((x) => x.key === "kcal");
    const protein = r.nutrition.rows.find((x) => x.key === "protein");
    expect(kcal).toMatchObject({ perDay: 700, coverage: 1, reliable: true, limit: { max: 2000 } });
    expect(protein?.perDay).toBe(14);
    expect(r.nutrition).toMatchObject({ elapsedDays: 4, loggedDays: 2, skippedDays: 1, missedDays: 1, entries: 3, offPlanEntries: 2 });
    expect(r.nutrition.topFoods).toEqual([{ foodId: "rice", days: 2 }]);
  });

  it("keeps unknown energy unknown: a food without kcal lowers the coverage and is not a zero", () => {
    const r = buildWeekReport({ ...base, meals: [ate(D(2), "rice", 100), ate(D(2), "mystery", 100)] });
    if (r.nutrition.status !== "ready") throw new Error(r.nutrition.status);
    const kcal = r.nutrition.rows[0];
    expect(kcal?.perDay).toBe(400);
    expect(kcal?.coverage).toBe(0.5);
    expect(kcal?.reliable).toBe(false);
  });

  it("sums the sessions of the week, with time and distance only where known", () => {
    const activities = [run(D(2), 1800, 5000), run(D(4), 3600), run("2026-11-09" as IsoDate, 600, 1000)];
    const r = buildWeekReport({ ...base, activities });
    expect(r.training).toMatchObject({ done: 2, seconds: 5400, meters: 5000, volumeKg: null, recordsBeaten: 0, planned: 0 });
    expect(buildWeekReport(base).training).toMatchObject({ done: 0, seconds: null, meters: null });
  });

  it("gives the mean weight of the last 7 days and the change against the week before", () => {
    // Window ending Oct 29: 73.0, 72.8, 72.6 -> 72.8. Window ending Nov 5 (Oct 30-Nov 5): 72.4, 72.2, 72.0 -> 72.2.
    const weighIns = [weigh("2026-10-27" as IsoDate, 73), weigh("2026-10-28" as IsoDate, 72.8), weigh("2026-10-29" as IsoDate, 72.6), weigh("2026-10-31" as IsoDate, 72.4), weigh(D(2), 72.2), weigh(D(4), 72)];
    const r = buildWeekReport({ ...base, weighIns });
    expect(r.body.weightMean).toBeCloseTo(72.2, 9);
    expect(r.body.weightSamples).toBe(3);
    expect(r.body.weightChange).toBeCloseTo(-0.6, 9);
    expect(buildWeekReport(base).body).toMatchObject({ weightMean: null, weightChange: null, sleepMinutes: null });
  });

  it("averages sleep over the days that have it and says whether it was measured", () => {
    const r = buildWeekReport({ ...base, wellness: [sleep(D(2), 420, "device"), sleep(D(3), 480, "device"), sleep(D(4), 360, "user")] });
    expect(r.body.sleepMinutes).toEqual({ mean: 420, days: 3, provenance: "user" });
    expect(buildWeekReport({ ...base, wellness: [sleep(D(2), 400, "device")] }).body.sleepMinutes?.provenance).toBe("measured");
  });

  it("totals the purchases that carry a price and counts the others as missing, never as zero", () => {
    const r = buildWeekReport({ ...base, movements: [buy(D(2), 1250), buy(D(3), 450), buy(D(4)), buy("2026-11-09" as IsoDate, 999)] });
    expect(r.spending).toMatchObject({ status: "ready", purchases: 3, unpriced: 1 });
    if (r.spending.status === "ready") expect(r.spending.total?.minor).toBe(1700);
    expect(buildWeekReport(base).spending).toMatchObject({ status: "ready", purchases: 0, total: null, unpriced: 0 });
    expect(buildWeekReport({ ...base, movements: [buy(D(2))] }).spending).toMatchObject({ purchases: 1, total: null, unpriced: 1 });
  });

  it("marks, per day, check-in, meals and training; a future day is not a missed one", () => {
    const r = buildWeekReport({ ...base, weighIns: [weigh(D(2), 72)], meals: [ate(D(3), "rice", 100)], activities: [run(D(2), 600)], skippedDays: new Set([D(4)]) });
    expect(r.habits).toMatchObject({ checkins: 1, mealDays: 1, workoutDays: 1 });
    expect(r.habits.days.map((d) => [d.checkin, d.meals, d.workout, d.skipped, d.future])).toEqual([
      [true, false, true, false, false],
      [false, true, false, false, false],
      [false, false, false, true, false],
      [false, false, false, false, false],
      [false, false, false, false, true],
      [false, false, false, false, true],
      [false, false, false, false, true],
    ]);
  });

  it("recognises a week with nothing recorded", () => {
    expect(isEmptyWeek(buildWeekReport(base))).toBe(true);
    expect(isEmptyWeek(buildWeekReport({ ...base, meals: [ate(D(2), "rice", 100)] }))).toBe(false);
  });
});

describe("buildWeekReport: days, limit and previous week", () => {
  it("gives one figure per day (null for a day not logged), the days inside the energy limit and the week before", () => {
    // Previous week (26 Oct - 1 Nov): 100 g rice on Mon 26 Oct = 400 kcal. This week: Mon 800 kcal (over 700), Tue 600 kcal (inside).
    const meals = [ate("2026-10-26" as IsoDate, "rice", 100), ate(D(2), "rice", 200), ate(D(3), "rice", 150)];
    const r = buildWeekReport({ ...base, meals, limits: { kcal: { max: 700 } } });
    if (r.nutrition.status !== "ready") throw new Error(r.nutrition.status);
    expect(r.nutrition.days.map((d) => d.kcal)).toEqual([800, 600, null, null, null, null, null]);
    expect(r.nutrition.days.map((d) => d.future)).toEqual([false, false, false, false, true, true, true]);
    expect(r.nutrition.days.map((d) => d.inLimit)).toEqual([false, true, null, null, null, null, null]);
    expect(r.nutrition.daysInLimit).toEqual({ count: 1, of: 2 });
    expect(r.nutrition.previous).toMatchObject({ kcal: 400, loggedDays: 1 });
  });

  it("has no day count without an energy limit, and no previous mean without a logged day", () => {
    const r = buildWeekReport({ ...base, meals: [ate(D(2), "rice", 100)] });
    if (r.nutrition.status !== "ready") throw new Error(r.nutrition.status);
    expect(r.nutrition.daysInLimit).toBeNull();
    expect(r.nutrition.previous).toEqual({ kcal: null, protein: null, loggedDays: 0 });
  });
});

describe("buildWeekReport: the plan, one by one, and the week before (SNW-1041, SNW-881)", () => {
  const plan = (id: string, day: IsoDate, sport: string, title = id): PlannedWorkout => unwrap(createPlannedWorkout({ id, day, title, sport, script: "", source: "local", sync: "local-only" }));

  it("names the planned workouts of the days already over that nothing done covers; today and the future are not missed", () => {
    const planned = [plan("p-run", D(2), "run"), plan("p-ride", D(3), "ride", "Easy ride"), plan("p-today", D(5), "run"), plan("p-next", D(7), "run")];
    const r = buildWeekReport({ ...base, planned, activities: [run(D(2), 1800)] });
    expect(r.training.missed).toEqual([{ id: "p-ride", day: D(3), title: "Easy ride", sport: "ride" }]);
    expect(r.training.planned).toBe(4);
  });

  it("compares sessions and time with the same days of the week before, only when the week before has something recorded", () => {
    // Today Thu 5 Nov: the same four days before are 26-29 Oct. One run on 27 Oct (3600 s); this week two runs (1800 + 1800 s).
    const activities = [run("2026-10-27" as IsoDate, 3600), run("2026-11-01" as IsoDate, 600), run(D(2), 1800), run(D(4), 1800)];
    const r = buildWeekReport({ ...base, activities });
    expect(r.training.previous).toEqual({ sessions: 1, seconds: 3600 });
    expect(buildWeekReport({ ...base, activities: [run(D(2), 1800)] }).training.previous).toBeNull();
  });

  it("shows the energy change only when both periods have at least half of their days logged", () => {
    const week = (monday: string, n: number) => Array.from({ length: n }, (_, i) => ate(`${monday.slice(0, 8)}${String(Number(monday.slice(8)) + i).padStart(2, "0")}` as IsoDate, "rice", 100));
    const few = buildWeekReport({ ...base, meals: [ate("2026-10-26" as IsoDate, "rice", 50), ...week("2026-11-02", 4)] });
    if (few.nutrition.status !== "ready") throw new Error("status");
    expect(few.nutrition.kcalChange).toBeNull();
    const enough = buildWeekReport({ ...base, meals: [...Array.from({ length: 4 }, (_, i) => ate(`2026-10-2${6 + i}` as IsoDate, "rice", 50)), ...week("2026-11-02", 4)] });
    if (enough.nutrition.status !== "ready") throw new Error("status");
    expect(enough.nutrition.kcalChange).toBe(200);
  });
});

describe("buildWeekReport: extended wellbeing (SNW-885)", () => {
  const well = (day: IsoDate, input: Partial<Parameters<typeof createDailyWellness>[0]>): DailyWellness => unwrap(createDailyWellness({ id: `x${++n}`, day, ...input }));

  it("keeps each HRV method on its own row: rMSSD as the geometric mean with at least three readings, the others as plain means", () => {
    const wellness = [
      well(D(2), { hrv: { value: 40, source: "device", method: "rmssd" } }),
      well(D(3), { hrv: { value: 50, source: "device", method: "rmssd" } }),
      well(D(4), { hrv: { value: 80, source: "device", method: "rmssd" } }),
      well("2026-11-05" as IsoDate, { hrv: { value: 60, source: "intervals", method: "sdnn" } }),
    ];
    const hrv = buildWeekReport({ ...base, wellness }).body.hrv;
    expect(hrv.map((row) => row.method)).toEqual(["rmssd", "sdnn"]);
    expect(hrv[0]?.mean).toBeCloseTo(54.288, 3);
    expect(hrv[0]?.derived).toBe(true);
    expect(hrv[1]).toMatchObject({ mean: 60, days: 1, derived: false, provenance: "measured" });
  });

  it("gives no rMSSD number with fewer than three readings, and no row at all for a week without readings", () => {
    const two = [well(D(2), { hrv: { value: 40, source: "user", method: "rmssd" } }), well(D(3), { hrv: { value: 50, source: "user", method: "rmssd" } })];
    expect(buildWeekReport({ ...base, wellness: two }).body.hrv).toEqual([]);
    expect(buildWeekReport(base).body.hrv).toEqual([]);
  });

  it("averages soreness and water over the days recorded, and leaves them missing otherwise", () => {
    const wellness = [well(D(2), { doms: { value: 4, source: "user" }, waterMl: { value: 2000, source: "user" } }), well(D(3), { doms: { value: 2, source: "user" } })];
    const body = buildWeekReport({ ...base, wellness }).body;
    expect(body.doms).toMatchObject({ mean: 3, days: 2 });
    expect(body.waterMl).toMatchObject({ mean: 2000, days: 1 });
    expect(buildWeekReport(base).body.doms).toBeNull();
  });
});

describe("buildWeekReport: records from activities (SNW-880)", () => {
  it("counts the longest distance of a sport that beats everything before the week, never a first result", () => {
    // Runs before the week: 8 km (Oct 20) and 10 km (Oct 27). This week: 10.5 km (Nov 3) beats them; the ride (Nov 2) is the first of its sport.
    const ride = unwrap(createActivity({ id: "r1", source: "manual", sport: "ride", day: D(2), durationSeconds: 3600, distanceMeters: 30000 }));
    const activities = [run("2026-10-20" as IsoDate, 2400, 8000), run("2026-10-27" as IsoDate, 3000, 10000), run(D(3), 3300, 10500), ride];
    expect(buildWeekReport({ ...base, activities }).training.recordsBeaten).toBe(1);
    expect(buildWeekReport({ ...base, activities: activities.slice(0, 2) }).training.recordsBeaten).toBe(0);
  });

  it("does not count an equal distance, and a stored record of the same sport raises the bar", () => {
    const activities = [run("2026-10-27" as IsoDate, 3000, 10000), run(D(3), 3300, 10000)];
    expect(buildWeekReport({ ...base, activities }).training.recordsBeaten).toBe(0);
    const higher = [run("2026-10-27" as IsoDate, 3000, 10000), run(D(3), 3300, 10500)];
    const stored = { id: "pr", kind: "max-distance" as const, subject: "run", value: 12000, unit: "m" as const, day: "2026-09-01" as IsoDate };
    expect(buildWeekReport({ ...base, activities: higher, records: [stored] }).training.recordsBeaten).toBe(0);
  });
});

describe("buildWeekReport: habit series over 4 and 12 weeks (SNW-886)", () => {
  it("counts the days with a check-in, a meal and a workout in the last 28 and 84 days, with no score", () => {
    // Window ends Thu 5 Nov: the 28 days start Fri 9 Oct; the 84 days start Fri 14 Aug.
    const meals = [ate(D(2), "rice", 100), ate("2026-10-10" as IsoDate, "rice", 100), ate("2026-09-01" as IsoDate, "rice", 100)];
    const weighIns = [weigh(D(4), 72), weigh("2026-10-09" as IsoDate, 73), weigh("2026-08-14" as IsoDate, 74)];
    const activities = [run("2026-10-08" as IsoDate, 600), run(D(5), 600)];
    const series = buildWeekReport({ ...base, meals, weighIns, activities }).habits.series;
    expect(series).toEqual([
      { weeks: 4, days: 28, checkinDays: 2, mealDays: 2, workoutDays: 1 },
      { weeks: 12, days: 84, checkinDays: 3, mealDays: 3, workoutDays: 2 },
    ]);
  });
});

describe("buildWeekReport: spending by aisle and by food (SNW-884)", () => {
  it("splits what was paid by aisle and by food, biggest first, the unpriced purchases staying out of both", () => {
    const rice = { ...food("rice", 400, 8), aisle: "pantry" as const, aisleBy: "user" as const };
    const milk = { ...food("milk", 60, 3), aisle: "dairy" as const, aisleBy: "user" as const };
    const movement = (foodId: string, day: IsoDate, paid?: number): StockMovement => ({ ...buy(day, paid), foodId });
    const foods: ReadonlyMap<string, Food> = new Map<string, Food>([["rice", rice], ["milk", milk]]);
    const movements = [movement("rice", D(2), 300), movement("milk", D(3), 500), movement("rice", D(4), 300), movement("milk", D(4))];
    const r = buildWeekReport({ ...base, foods, movements });
    if (r.spending.status !== "ready") throw new Error("status");
    expect(r.spending.byAisle.map((g) => [g.aisle, g.spent.minor, g.purchases])).toEqual([["pantry", 600, 2], ["dairy", 500, 1]]);
    expect(r.spending.byFood.map((g) => [g.name, g.spent.minor])).toEqual([["rice", 600], ["milk", 500]]);
    expect(r.spending.unpriced).toBe(1);
  });
});

describe("buildWeekReport: photos of the week (SNW-934)", () => {
  it("counts the progress photos taken Monday to Sunday", () => {
    const photoDays = [D(2), D(2), D(8), "2026-11-09" as IsoDate, "2026-11-01" as IsoDate];
    expect(buildWeekReport({ ...base, photoDays }).photos).toBe(3);
    expect(buildWeekReport(base).photos).toBe(0);
  });
});
