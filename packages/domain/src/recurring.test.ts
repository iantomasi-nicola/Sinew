import { describe, expect, it } from "vitest";
import { isIsoDate, weekdayIndex, type IsoDate } from "./calendar";
import { createPlanItem, type PlanItem, type PlanRef } from "./mealplan";
import { createQuantity } from "./quantity";
import { createRecurringMeal, itemsFromProposal, proposeRecurring, pruneSkips, recurringFromMeal, recurringFromTemplate, recurringIdsNeeded, skipDay, type RecurringMeal } from "./recurring";
import type { Result } from "./result";
import { createWeekTemplate } from "./weektemplate";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const MON = day("2026-12-21");
const TUE = day("2026-12-22");
const WED = day("2026-12-23");
const oats: PlanRef = { kind: "food", foodId: "oats", quantity: value(createQuantity(60, "g")) };
const milk: PlanRef = { kind: "food", foodId: "milk", quantity: value(createQuantity(200, "ml")) };
const rule = (over: Partial<Parameters<typeof createRecurringMeal>[0]> = {}): RecurringMeal =>
  value(createRecurringMeal({ id: "r1", name: "Colazione", slot: "breakfast", weekdays: [0, 2], refs: [oats, milk], ...over }));
const item = (id: string, d: IsoDate, slot: string): PlanItem => value(createPlanItem({ id, day: d, slot, ref: oats }));

describe("createRecurringMeal", () => {
  it("normalises days (sorted, unique), trims, and freezes", () => {
    const r = rule({ weekdays: [4, 0, 4], name: "  Colazione  " });
    expect(r.weekdays).toEqual([0, 4]);
    expect(r.name).toBe("Colazione");
    expect(Object.isFrozen(r)).toBe(true);
  });
  it.each([
    [{ name: " " }, "invalid-name"],
    [{ name: "x".repeat(81) }, "invalid-name"],
    [{ slot: "" }, "invalid-slot"],
    [{ weekdays: [] }, "invalid-weekdays"],
    [{ weekdays: [7] }, "invalid-weekdays"],
    [{ weekdays: [1.5] }, "invalid-weekdays"],
    [{ refs: [] }, "empty-refs"],
    [{ refs: [{ kind: "food", foodId: "a", quantity: { amount: 0, unit: "g" } } as PlanRef] }, "invalid-quantity"],
    [{ id: "" }, "invalid-id"],
  ] as const)("refuses %j", (over, error) => {
    const made = createRecurringMeal({ id: "r1", name: "A", slot: "lunch", weekdays: [1], refs: [oats], ...over });
    expect(made).toEqual({ ok: false, error });
  });
  it("refuses a skipped day that is not a date", () => {
    expect(createRecurringMeal({ id: "r", name: "A", slot: "s", weekdays: [1], refs: [oats], skipped: ["x" as IsoDate] })).toEqual({ ok: false, error: "invalid-skip" });
  });
});

describe("proposeRecurring", () => {
  it("proposes on a matching weekday when the meal is empty, never before today", () => {
    expect(proposeRecurring([rule()], [], MON, MON).map((p) => p.day)).toEqual([MON]);
    expect(proposeRecurring([rule()], [], WED, MON)).toHaveLength(1);
    expect(proposeRecurring([rule()], [], TUE, MON)).toHaveLength(0); // Tuesday is not a repeat day
    expect(proposeRecurring([rule()], [], MON, TUE)).toHaveLength(0); // the past is not planned
  });
  it("is a pure projection: the plan is never changed and the call is repeatable", () => {
    const plan = Object.freeze([item("a", TUE, "lunch")]);
    expect(proposeRecurring([rule()], plan, MON, MON)).toEqual(proposeRecurring([rule()], plan, MON, MON));
    expect(plan).toHaveLength(1);
  });
  it("leaves a meal that already has something alone, and other days' items do not block", () => {
    expect(proposeRecurring([rule()], [item("a", MON, "breakfast")], MON, MON)).toHaveLength(0);
    expect(proposeRecurring([rule()], [item("a", MON, "lunch"), item("b", WED, "breakfast")], MON, MON)).toHaveLength(1);
  });
  it("skips paused rules and days the person skipped", () => {
    expect(proposeRecurring([rule({ paused: true })], [], MON, MON)).toHaveLength(0);
    const skipped = value(skipDay(rule(), MON, MON));
    expect(proposeRecurring([skipped], [], MON, MON)).toHaveLength(0);
    expect(proposeRecurring([skipped], [], WED, MON)).toHaveLength(1);
  });
  it("proposes one rule per empty meal: the first by name, the other waits", () => {
    const a = rule({ id: "a", name: "Avena" });
    const b = rule({ id: "b", name: "Zuppa" });
    expect(proposeRecurring([b, a], [], MON, MON).map((p) => p.rule.id)).toEqual(["a"]);
  });
  it("matches the weekday used by the plan (Monday is 0)", () => {
    expect(weekdayIndex(MON)).toBe(0);
    expect(weekdayIndex(day("2026-12-27"))).toBe(6);
  });
});

describe("itemsFromProposal", () => {
  it("makes one unlocked item per thing, in the proposal's day and meal", () => {
    const [proposal] = proposeRecurring([rule()], [], MON, MON);
    if (proposal === undefined) throw new Error("no proposal");
    const items = value(itemsFromProposal(proposal, ["i1", "i2"]));
    expect(items.map((i) => [i.id, i.day, i.slot, i.locked])).toEqual([["i1", MON, "breakfast", undefined], ["i2", MON, "breakfast", undefined]]);
    expect(itemsFromProposal(proposal, ["i1"])).toEqual({ ok: false, error: "missing-ids" });
  });
});

describe("skips", () => {
  it("forgets days older than two weeks, keeps recent and future ones", () => {
    expect(pruneSkips([day("2026-12-01"), day("2026-12-20"), day("2027-01-05")], day("2026-12-25"))).toEqual([day("2026-12-20"), day("2027-01-05")]);
  });
});

describe("recurringFromMeal", () => {
  it("repeats the meal on the weekday it was taken from", () => {
    const made = value(recurringFromMeal([item("a", WED, "dinner")], { day: WED, slot: "dinner" }, { id: "r", name: "Cena" }));
    expect(made.weekdays).toEqual([2]);
    expect(made.refs).toEqual([oats]);
  });
  it("an empty meal has nothing to repeat", () => {
    expect(recurringFromMeal([], { day: WED, slot: "dinner" }, { id: "r", name: "Cena" })).toEqual({ ok: false, error: "empty-refs" });
  });
});

describe("recurringFromTemplate", () => {
  const template = value(
    createWeekTemplate({
      id: "t",
      name: "Base",
      entries: [
        { offset: 0, slot: "breakfast", ref: oats },
        { offset: 2, slot: "breakfast", ref: oats },
        { offset: 4, slot: "breakfast", ref: milk },
        { offset: 0, slot: "dinner", ref: milk },
        { offset: 0, slot: "dinner", ref: oats },
      ],
    }),
  );
  it("joins the same meal on several days into one rule", () => {
    expect(recurringIdsNeeded(template)).toBe(3);
    const rules = value(recurringFromTemplate(template, ["a", "b", "c"]));
    expect(rules.map((r) => [r.slot, r.weekdays, r.refs.length])).toEqual([["breakfast", [0, 2], 1], ["dinner", [0], 2], ["breakfast", [4], 1]]);
  });
  it("needs one id per rule", () => {
    expect(recurringFromTemplate(template, ["a"])).toEqual({ ok: false, error: "missing-ids" });
  });
});
