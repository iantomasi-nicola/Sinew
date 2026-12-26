import { createFood, createMealLogEntry, type Food, type MealLogEntry } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { day, must, qty, uuid } from "../../test-support/kitchen";
import { anyOver, detailFigures, diaryBars, eatenInSlot, goalOf } from "./diary";
import { buildDay, type Data } from "./mealplan";

/* Rice 350 kcal, 7 P, 78 C, 1 F, 2 fibre, 40 sugars per 100 g. Mystery: 100 kcal, everything else unknown. */
const RICE: Food = must(createFood({ id: uuid(1), name: "Riso di prova", basis: "g", per100: { kcal: 350, protein: 7, carbs: 78, fat: 1, fibre: 2, sugars: 40 }, source: "user" }));
const MYSTERY: Food = must(createFood({ id: uuid(3), name: "Misterioso di prova", basis: "g", per100: { kcal: 100, protein: null, carbs: null, fat: null }, source: "user" }));
const MON = day("2026-11-02");
const data = (log: readonly MealLogEntry[]): Data => ({ foods: new Map([RICE, MYSTERY].map((f) => [f.id, f])), recipes: new Map(), plan: [], log, prices: new Map() });
const eat = (n: number, foodId: string, grams: number): MealLogEntry => must(createMealLogEntry({ id: uuid(n), day: MON, slot: "lunch", ref: { kind: "food", foodId, quantity: qty(grams, "g") } }));
const bar = (bars: ReturnType<typeof diaryBars>, key: string) => bars.find((b) => b.key === key);

describe("diaryBars", () => {
  it("says «none» without a limit, never a goal of 0", () => {
    const bars = diaryBars(buildDay(MON, data([eat(10, RICE.id, 100)]), {}), {});
    expect(bars.map((b) => b.state)).toEqual(["none", "none", "none", "none"]);
    expect(bars.every((b) => b.goal === null && b.share === 0)).toBe(true);
  });

  it("says «empty» when nothing was logged: a day not recorded is not a day of zero", () => {
    const limits = { kcal: { max: 1800 } };
    const bars = diaryBars(buildDay(MON, data([]), limits), limits);
    expect(bar(bars, "kcal")).toMatchObject({ state: "empty", eaten: null, goal: 1800, share: 0 });
  });

  it("fills the bar up to the goal and keeps the room left (the log, not the plan)", () => {
    const limits = { kcal: { max: 1000 }, protein: { min: 60 } };
    const bars = diaryBars(buildDay(MON, data([eat(10, RICE.id, 100)]), limits), limits);
    expect(bar(bars, "kcal")).toMatchObject({ state: "within", goalKind: "max", share: 0.35, left: 650 });
    expect(bar(bars, "protein")).toMatchObject({ state: "under", goalKind: "min", left: 53 });
  });

  it("is «over» past a ceiling with the amount above it, the bar full, and a floor reached is never over", () => {
    const limits = { kcal: { max: 900 }, protein: { min: 5 } };
    const bars = diaryBars(buildDay(MON, data([eat(10, RICE.id, 300)]), limits), limits);
    expect(bar(bars, "kcal")).toMatchObject({ state: "over", share: 1, left: null });
    expect(bar(bars, "kcal")?.over).toBeCloseTo(150, 6);
    expect(bar(bars, "protein")?.state).toBe("within");
    expect(anyOver(bars)).toBe(true);
  });

  it("keeps a macro with no data «unknown», not zero", () => {
    const limits = { protein: { min: 60 } };
    const bars = diaryBars(buildDay(MON, data([eat(10, MYSTERY.id, 100)]), limits), limits);
    expect(bar(bars, "protein")).toMatchObject({ state: "unknown", eaten: null });
  });

  it("draws a range against its maximum", () => {
    expect(goalOf({ min: 1500, max: 1800 })).toEqual({ goal: 1800, kind: "max" });
    expect(goalOf({ min: 90 })).toEqual({ goal: 90, kind: "min" });
    expect(goalOf(undefined)).toBeNull();
  });
});

describe("detailFigures", () => {
  it("adds up fibre and sugars of the log and leaves a missing datum unknown", () => {
    const figures = detailFigures(MON, data([eat(10, RICE.id, 200)]));
    expect(figures.find((f) => f.key === "fibre")?.eaten).toEqual({ amount: 4, partial: false });
    expect(figures.find((f) => f.key === "sugars")?.eaten?.amount).toBeCloseTo(80, 6);
    expect(figures.find((f) => f.key === "salt")?.eaten).toBeNull();
  });
  it("is empty when nothing was logged", () => {
    expect(detailFigures(MON, data([]))).toEqual([]);
  });
});

describe("eatenInSlot", () => {
  it("adds up only the entries of that meal and says null for a meal with nothing logged", () => {
    const snack = must(createMealLogEntry({ id: uuid(11), day: MON, slot: "snack", ref: { kind: "food", foodId: RICE.id, quantity: qty(100, "g") } }));
    const log = [eat(10, RICE.id, 200), snack];
    expect(eatenInSlot(MON, "lunch", data(log))?.kcal).toEqual({ amount: 700, partial: false });
    expect(eatenInSlot(MON, "snack", data(log))?.carbs).toEqual({ amount: 78, partial: false });
    expect(eatenInSlot(MON, "dinner", data(log))).toBeNull();
  });
});
