import { createPlanItem, createWeekTemplate, type PlanItem } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { day, must, qty, uuid } from "../../test-support/kitchen";
import { changesByDay, planTemplate } from "./templates";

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
