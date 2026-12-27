import { createFood, createMealLogEntry, createQuantity, createWeighIn, type IsoDate } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { weekBrief } from "./brief";
import { makeFmt } from "./format";
import { REPORT_MESSAGES } from "./messages";
import { buildWeekReport, type ReportInput } from "./report";

const unwrap = <T,>(r: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!r.ok) throw new Error(String(r.error));
  return r.value;
};
const D = (n: number): IsoDate => `2026-11-0${n}` as IsoDate;
const rice = unwrap(createFood({ id: "rice", name: "rice", basis: "g", per100: { kcal: 400, protein: 8 }, source: "user" }));
const ate = (id: string, day: IsoDate, grams: number) => unwrap(createMealLogEntry({ id, day, slot: "lunch", ref: { kind: "food", foodId: "rice", quantity: unwrap(createQuantity(grams, "g")) } }));
const base: ReportInput = { week: D(3), today: D(5), meals: [], foods: new Map([["rice", rice]]), recipes: new Map(), skippedDays: new Set(), limits: null, weighIns: [], wellness: [], sessions: [], activities: [], planned: [], records: [], dismissed: [], movements: [], extraPurchases: [], health: [], photoDays: [] };
const f = makeFmt("en", (key) => REPORT_MESSAGES.en[key]);

describe("weekBrief", () => {
  it("leaves the comparison out when the week before has too few days logged", () => {
    const meals = [ate("a", "2026-10-26" as IsoDate, 100), ate("b", D(2), 200), ate("c", D(3), 150)];
    expect(weekBrief(buildWeekReport({ ...base, meals }), f).join(" ")).not.toContain("Against last week");
  });

  it("says nothing when the week has nothing, never a zero", () => {
    expect(weekBrief(buildWeekReport(base), f)).toEqual([]);
  });

  it("states the mean against the goal in words, the days inside it, and the change on last week", () => {
    // Mon 800 kcal, Tue 600 kcal -> mean 700 against a 600 ceiling: 100 above. Last week: 400 kcal on four days (enough to compare): +300.
    const meals = [...[26, 27, 28, 29].map((d) => ate(`a${d}`, `2026-10-${d}` as IsoDate, 100)), ate("b", D(2), 200), ate("c", D(3), 150)];
    const lines = weekBrief(buildWeekReport({ ...base, meals, limits: { kcal: { max: 600 } } }), f);
    expect(lines[0]).toBe("You ate 700 kcal a day on average: 100 kcal above your goal.");
    expect(lines).toContain("Inside your energy goal on 1 of 2 days.");
    expect(lines).toContain("Against last week: +300 kcal a day.");
  });

  it("leaves out the comparison when last week was not logged, and says the weight change with its sign", () => {
    const weighIns = [unwrap(createWeighIn({ id: "w1", day: D(2), weightKg: 80, source: "manual" })), unwrap(createWeighIn({ id: "w2", day: D(3), weightKg: 80, source: "manual" }))];
    const lines = weekBrief(buildWeekReport({ ...base, meals: [ate("b", D(2), 100)], weighIns }), f);
    expect(lines.some((l) => l.startsWith("Against last week"))).toBe(false);
    expect(lines.some((l) => l.startsWith("Average weight 80"))).toBe(true);
  });
});
