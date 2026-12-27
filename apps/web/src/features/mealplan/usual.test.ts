import { createFood, createMealLogEntry, type Food, type MealLogEntry } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { day, must, qty, uuid } from "../../test-support/kitchen";
import type { Data } from "./mealplan";
import { slotsNear, usualNow } from "./usual";

const food = (n: number, name: string): Food => must(createFood({ id: uuid(n), name, basis: "g", per100: { kcal: 350, protein: 7, carbs: 78, fat: 1 }, source: "user" }));
const RICE = food(1, "Riso di prova");
const CHICKEN = food(2, "Pollo di prova");
const data = (over: Partial<Data> = {}): Data => ({ foods: new Map([RICE, CHICKEN].map((f) => [f.id, f])), recipes: new Map(), plan: [], log: [], prices: new Map(), ...over });

describe("the meals an hour touches (±90 minutes)", () => {
  const at = (h: number, m = 0): number => h * 60 + m;
  it("is one meal in the middle of it, and two near the edge of another", () => {
    expect(slotsNear(at(8))).toEqual(["breakfast"]);
    expect(slotsNear(at(12, 30))).toEqual(["lunch"]);
    expect(slotsNear(at(10, 30))).toEqual(["breakfast", "lunch"]);
    expect(slotsNear(at(16))).toEqual(["lunch", "snack"]);
  });
  it("wraps around midnight", () => {
    expect(slotsNear(at(23, 30))).toEqual(["dinner", "snack"]);
    expect(slotsNear(at(0, 10))).toEqual(["dinner", "snack"]);
  });
});

describe("usualNow: what is usually eaten around this hour (D3)", () => {
  const eat = (n: number, d: string, slot: string, foodId: string, grams: number): MealLogEntry =>
    must(createMealLogEntry({ id: uuid(500 + n), day: day(d), slot, ref: { kind: "food", foodId, quantity: qty(grams, "g") } }));
  const TODAY = day("2026-11-10");
  const log = [
    eat(1, "2026-11-05", "breakfast", RICE.id, 40),
    eat(2, "2026-11-06", "breakfast", RICE.id, 60),
    eat(3, "2026-11-07", "breakfast", RICE.id, 60),
    eat(4, "2026-11-07", "breakfast", CHICKEN.id, 100),
    eat(5, "2026-11-09", "lunch", CHICKEN.id, 100),
  ];
  const at = (h: number, m = 0): number => h * 60 + m;

  it("proposes the most eaten food of the meals the hour touches, in the usual amount, with how many times", () => {
    const usual = usualNow(log, data(), TODAY, at(8));
    expect(usual).toEqual({ meal: { kind: "ref", ref: { kind: "food", foodId: RICE.id, quantity: qty(60, "g") } }, name: "Riso di prova", count: 3 });
  });
  it("proposes nothing below three times, or when the food is gone, and only looks at the last 60 days", () => {
    expect(usualNow(log, data(), TODAY, at(13))).toBeNull();
    expect(usualNow(log, data({ foods: new Map() }), TODAY, at(8))).toBeNull();
    expect(usualNow(log, data(), day("2027-02-01"), at(8))).toBeNull();
  });
});

