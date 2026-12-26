import { createPlanItem, createWeekTemplate, type PlanItem } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { day, must, qty, uuid } from "../../test-support/kitchen";
import { addDays } from "@sinew/domain";
import { changesByDay, planTemplate, planTemplateWeeks } from "./templates";

/*
  Synthetic week: Monday 2 Nov 2026. The template has 3 entries: Mon lunch, Mon dinner, Wed lunch.
  The target week already holds: Mon lunch (eaten), Mon dinner (free), Tue snack (locked), Wed lunch (free).
*/
const MON = day("2026-11-02");
const TUE = day("2026-11-03");
const WED = day("2026-11-04");
const food = (n: number) => ({ kind: "food", foodId: uuid(n), quantity: qty(100, "g") }) as const;
const item = (n: number, d: typeof MON, slot: string, locked = false): PlanItem => must(createPlanItem({ id: uuid(100 + n), day: d, slot, ref: food(n), ...(locked ? { locked } : {}) }));

const TEMPLATE = must(createWeekTemplate({ id: uuid(1), name: "Tipo", entries: [{ offset: 0, slot: "lunch", ref: food(31) }, { offset: 0, slot: "dinner", ref: food(32) }, { offset: 2, slot: "lunch", ref: food(33) }] }));
const PLAN = [item(1, MON, "lunch"), item(2, MON, "dinner"), item(3, TUE, "snack", true), item(4, WED, "lunch")];
const IDS = [uuid(201), uuid(202), uuid(203)];
const EATEN = new Set([uuid(101)]);

describe("planTemplate", () => {
  it("replace: eaten and locked items stay, their meals get no entry, everything else is swapped", () => {
    const out = must(planTemplate(TEMPLATE, PLAN, MON, EATEN, "replace", IDS));
    // Removed by hand: Mon dinner (102) and Wed lunch (104). Kept: Mon lunch eaten (101), Tue snack locked (103).
    expect(out.removed.map((i) => i.id).sort()).toEqual([uuid(102), uuid(104)]);
    // Created by hand: Mon dinner and Wed lunch (Mon lunch is held by the eaten meal).
    expect(out.created.map((i) => `${i.day}/${i.slot}`).sort()).toEqual(["2026-11-02/dinner", "2026-11-04/lunch"]);
    expect(out.skipped).toBe(1);
    // The eaten item is returned exactly as it was: not locked by the guard.
    expect(out.items.find((i) => i.id === uuid(101))?.locked).toBeUndefined();
    expect(out.items.find((i) => i.id === uuid(103))?.locked).toBe(true);
    expect(out.items).toHaveLength(4);
  });

  it("add: nothing is removed and an eaten meal does not stop an entry", () => {
    const out = must(planTemplate(TEMPLATE, PLAN, MON, EATEN, "add", IDS));
    expect(out.removed).toHaveLength(0);
    expect(out.created).toHaveLength(3);
    expect(out.skipped).toBe(0);
    expect(out.items).toHaveLength(7);
  });

  it("add: an entry on a meal held by a locked item is skipped and counted", () => {
    const out = must(planTemplate(TEMPLATE, [item(1, MON, "lunch", true)], MON, new Set(), "add", IDS));
    expect(out.created).toHaveLength(2);
    expect(out.skipped).toBe(1);
  });

  it("refuses a day that is not a Monday", () => {
    expect(planTemplate(TEMPLATE, PLAN, TUE, EATEN, "replace", IDS).ok).toBe(false);
  });

  it("changesByDay lists only the days that change, in week order", () => {
    const out = must(planTemplate(TEMPLATE, PLAN, MON, EATEN, "replace", IDS));
    expect(changesByDay(out, MON)).toEqual([
      { day: MON, added: 1, removed: 1 },
      { day: WED, added: 1, removed: 1 },
    ]);
  });
});

describe("planTemplateWeeks (several weeks in one go, SNW-821)", () => {
  const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => uuid(300 + i));

  it("applies the template to each week in turn: the entries of week N land N weeks later, one outcome per week", () => {
    const out = must(planTemplateWeeks(TEMPLATE, [], MON, 3, new Set(), "add", ids(9)));
    expect(out.weeks.map((w) => w.monday)).toEqual([MON, addDays(MON, 7), addDays(MON, 14)]);
    expect(out.weeks.map((w) => w.outcome.created.length)).toEqual([3, 3, 3]);
    expect(out.items).toHaveLength(9);
    expect(new Set(out.items.map((i) => i.id)).size).toBe(9);
    expect(out.items.filter((i) => i.day >= addDays(MON, 14)).map((i) => `${i.day}/${i.slot}`).sort()).toEqual(["2026-11-16/dinner", "2026-11-16/lunch", "2026-11-18/lunch"]);
  });

  it("one week gives the same plan as planTemplate", () => {
    const one = must(planTemplateWeeks(TEMPLATE, PLAN, MON, 1, EATEN, "replace", ids(3)));
    const plain = must(planTemplate(TEMPLATE, PLAN, MON, EATEN, "replace", ids(3)));
    expect(one.items).toEqual(plain.items);
    expect(one.skipped).toBe(plain.skipped);
  });

  it("replace keeps what is eaten or locked in every week, and counts what was skipped", () => {
    const later = item(9, addDays(MON, 7), "lunch", true);
    const out = must(planTemplateWeeks(TEMPLATE, [...PLAN, later], MON, 2, EATEN, "replace", ids(6)));
    expect(out.items.some((i) => i.id === later.id)).toBe(true);
    expect(out.skipped).toBe(2);
  });

  it("refuses a number of weeks that is not 1 to 4 and a day that is not a Monday", () => {
    expect(planTemplateWeeks(TEMPLATE, PLAN, MON, 0, EATEN, "add", ids(3)).ok).toBe(false);
    expect(planTemplateWeeks(TEMPLATE, PLAN, MON, 5, EATEN, "add", ids(15)).ok).toBe(false);
    expect(planTemplateWeeks(TEMPLATE, PLAN, TUE, 2, EATEN, "add", ids(6)).ok).toBe(false);
  });
});
