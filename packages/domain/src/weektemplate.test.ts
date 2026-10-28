import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, isIsoDate, toDayNumber, type IsoDate } from "./calendar";
import { createPlanItem, type PlanItem, type PlanRef } from "./mealplan";
import { createQuantity } from "./quantity";
import type { Result } from "./result";
import { applyTemplate, createWeekTemplate, MAX_TEMPLATE_NAME, weekToTemplate, type TemplateEntry, type WeekTemplate } from "./weektemplate";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
function deepFreeze<T>(x: T): T {
  if (typeof x === "object" && x !== null) {
    for (const v of Object.values(x)) deepFreeze(v);
    Object.freeze(x);
  }
  return x;
}

const mon = day("2026-10-26");
const nextMon = day("2026-11-02");
const rice: PlanRef = { kind: "food", foodId: "rice", quantity: value(createQuantity(150, "g")) };
const pilaf: PlanRef = { kind: "recipe", recipeId: "pilaf", servings: 2 };
const item = (id: string, d: IsoDate, slot: string, ref: PlanRef, locked?: boolean): PlanItem =>
  value(createPlanItem({ id, day: d, slot, ref, ...(locked === undefined ? {} : { locked }) }));

// A synthetic week: Monday lunch rice (locked), Monday dinner pilaf, Wednesday lunch rice, Sunday dinner pilaf; plus one item next week.
const week = (): PlanItem[] => [
  item("a", mon, "lunch", rice, true),
  item("b", mon, "dinner", pilaf),
  item("c", addDays(mon, 2), "lunch", rice),
  item("d", addDays(mon, 6), "dinner", pilaf),
  item("z", nextMon, "lunch", rice),
];
const template = (): WeekTemplate => value(weekToTemplate(week(), mon, " Cutting week ", "t1"));
const ids = (n: number, prefix = "n"): string[] => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

describe("createWeekTemplate", () => {
  const entry: TemplateEntry = { offset: 0, slot: " lunch ", ref: rice };
  it("trims, freezes and keeps the entries", () => {
    const t = value(createWeekTemplate({ id: "t", name: " Week ", entries: [entry] }));
    expect(t.name).toBe("Week");
    expect(t.entries[0]?.slot).toBe("lunch");
    expect(Object.isFrozen(t) && Object.isFrozen(t.entries)).toBe(true);
  });

  it.each([
    [{ id: " ", name: "n", entries: [entry] }, "invalid-id"],
    [{ id: "t", name: " ", entries: [entry] }, "invalid-name"],
    [{ id: "t", name: "x".repeat(MAX_TEMPLATE_NAME + 1), entries: [entry] }, "invalid-name"],
    [{ id: "t", name: "n", entries: [] }, "empty-template"],
    [{ id: "t", name: "n", entries: [{ ...entry, offset: 7 }] }, "invalid-offset"],
    [{ id: "t", name: "n", entries: [{ ...entry, offset: -1 }] }, "invalid-offset"],
    [{ id: "t", name: "n", entries: [{ ...entry, offset: 1.5 }] }, "invalid-offset"],
    [{ id: "t", name: "n", entries: [{ ...entry, slot: "" }] }, "invalid-slot"],
    [{ id: "t", name: "n", entries: [{ ...entry, ref: { kind: "recipe", recipeId: "p", servings: 0 } }] }, "invalid-servings"],
    [{ id: "t", name: "n", entries: [{ ...entry, ref: { kind: "food", foodId: "f", quantity: value(createQuantity(0, "g")) } }] }, "invalid-quantity"],
  ] as const)("refuses %j", (input, error) => {
    expect(createWeekTemplate(input)).toEqual({ ok: false, error });
  });
});

describe("weekToTemplate", () => {
  it("keeps relative days, slots and references, drops ids, dates and locks", () => {
    const t = template();
    expect(t.name).toBe("Cutting week");
    expect(t.entries).toEqual([
      { offset: 0, slot: "lunch", ref: rice },
      { offset: 0, slot: "dinner", ref: pilaf },
      { offset: 2, slot: "lunch", ref: rice },
      { offset: 6, slot: "dinner", ref: pilaf },
    ]);
    expect(JSON.stringify(t)).not.toMatch(/"locked"|2026-/);
  });

  it("orders by day and keeps the order inside a day", () => {
    const items = [item("1", addDays(mon, 3), "x", rice), item("2", mon, "second", rice), item("3", mon, "first", rice)];
    expect(value(weekToTemplate(items, mon, "n", "t")).entries.map((e) => [e.offset, e.slot])).toEqual([[0, "second"], [0, "first"], [3, "x"]]);
  });

  it("refuses a non-Monday, an empty week and a bad name", () => {
    expect(weekToTemplate(week(), addDays(mon, 1), "n", "t")).toEqual({ ok: false, error: "not-monday" });
    expect(weekToTemplate(week(), addDays(mon, 14), "n", "t")).toEqual({ ok: false, error: "empty-template" });
    expect(weekToTemplate(week(), mon, " ", "t")).toEqual({ ok: false, error: "invalid-name" });
  });
});

describe("applyTemplate", () => {
  it("adds the week to another Monday with the given ids, unlocked", () => {
    const items = week();
    const r = value(applyTemplate(template(), items, addDays(nextMon, 7), ids(4), { mode: "add", respectLocked: true }));
    const target = addDays(nextMon, 7);
    expect(r.created.map((i) => [i.id, i.day, i.slot])).toEqual([
      ["n0", target, "lunch"],
      ["n1", target, "dinner"],
      ["n2", addDays(target, 2), "lunch"],
      ["n3", addDays(target, 6), "dinner"],
    ]);
    expect(r.created.every((i) => i.locked === undefined)).toBe(true);
    expect(r.items).toEqual([...items, ...r.created]);
    expect(r.removed).toEqual([]);
    expect(r.skipped).toEqual([]);
  });

  it("add mode keeps what is already in the target week", () => {
    const r = value(applyTemplate(template(), week(), nextMon, ids(4), { mode: "add", respectLocked: true }));
    expect(r.items.map((i) => i.id)).toEqual(["a", "b", "c", "d", "z", "n0", "n1", "n2", "n3"]);
  });

  it("replace mode clears the target week but not locked items nor other weeks", () => {
    const r = value(applyTemplate(template(), week(), mon, ids(4), { mode: "replace", respectLocked: true }));
    expect(r.removed.map((i) => i.id)).toEqual(["b", "c", "d"]);
    expect(r.items.map((i) => i.id)).toEqual(["a", "z", "n0", "n1", "n2"]);
    expect(r.skipped).toEqual([{ offset: 0, slot: "lunch", ref: rice }]);
    expect(r.created.map((i) => i.id)).toEqual(["n0", "n1", "n2"]);
  });

  it("with respectLocked false, replace clears the locked items too and skips nothing", () => {
    const r = value(applyTemplate(template(), week(), mon, ids(4), { mode: "replace", respectLocked: false }));
    expect(r.removed.map((i) => i.id)).toEqual(["a", "b", "c", "d"]);
    expect(r.items.map((i) => i.id)).toEqual(["z", "n0", "n1", "n2", "n3"]);
    expect(r.skipped).toEqual([]);
  });

  it("add mode with respectLocked skips an entry on a day+slot held by a locked item only", () => {
    const r = value(applyTemplate(template(), week(), mon, ids(4), { mode: "add", respectLocked: true }));
    expect(r.skipped).toHaveLength(1);
    expect(r.created).toHaveLength(3);
  });

  it("applying a week's own template in replace mode gives the same content", () => {
    const items = week().map((i) => item(i.id, i.day, i.slot, i.ref));
    const t = value(weekToTemplate(items, mon, "n", "t"));
    const r = value(applyTemplate(t, items, mon, ids(4), { mode: "replace", respectLocked: true }));
    const content = (xs: readonly PlanItem[]) => xs.filter((i) => i.day < nextMon).map((i) => [i.day, i.slot, i.ref]);
    expect(content(r.items)).toEqual(content(items));
  });

  it("refuses too few ids, an empty id, a used id (even a removed one) and a non-Monday", () => {
    const t = template();
    expect(applyTemplate(t, week(), mon, ids(2), { mode: "add", respectLocked: false })).toEqual({ ok: false, error: "missing-ids" });
    expect(applyTemplate(t, week(), mon, ["", "b", "c", "d"], { mode: "add", respectLocked: false })).toEqual({ ok: false, error: "invalid-id" });
    expect(applyTemplate(t, week(), mon, ["x", "x", "y", "w"], { mode: "add", respectLocked: false })).toEqual({ ok: false, error: "duplicate-id" });
    expect(applyTemplate(t, week(), mon, ["b", "p", "q", "r"], { mode: "replace", respectLocked: false })).toEqual({ ok: false, error: "duplicate-id" });
    expect(applyTemplate(t, week(), addDays(mon, 1), ids(4), { mode: "add", respectLocked: false })).toEqual({ ok: false, error: "not-monday" });
  });

  it("refuses a hand-built template that breaks the rules", () => {
    const broken = { id: "t", name: "n", entries: [{ offset: 9, slot: "x", ref: rice }] } as WeekTemplate;
    expect(applyTemplate(broken, week(), mon, ids(1), { mode: "add", respectLocked: false })).toEqual({ ok: false, error: "invalid-offset" });
  });

  it("does not change its input", () => {
    const items = deepFreeze(week());
    const t = deepFreeze(template());
    const snapshot = JSON.stringify([items, t]);
    value(applyTemplate(t, items, mon, ids(4), { mode: "replace", respectLocked: true }));
    expect(JSON.stringify([items, t])).toBe(snapshot);
  });
});

describe("properties", () => {
  const refs = fc.oneof(
    fc.record({ kind: fc.constant("food" as const), foodId: fc.constantFrom("f1", "f2"), quantity: fc.integer({ min: 1, max: 900 }).map((n) => value(createQuantity(n, "g"))) }),
    fc.record({ kind: fc.constant("recipe" as const), recipeId: fc.constantFrom("r1", "r2"), servings: fc.integer({ min: 1, max: 6 }) }),
  );
  const plan = fc.array(fc.record({ offset: fc.integer({ min: 0, max: 6 }), slot: fc.constantFrom("breakfast", "lunch", "dinner"), ref: refs, locked: fc.boolean() }), { minLength: 1, maxLength: 12 });

  it("template -> apply onto an empty week reproduces the week's content with fresh unlocked ids", () => {
    fc.assert(fc.property(plan, (raw) => {
      const items = raw.map((r, i) => item(`o${i}`, addDays(mon, r.offset), r.slot, r.ref, r.locked));
      const t = value(weekToTemplate(items, mon, "n", "t"));
      const r = value(applyTemplate(t, items, nextMon, ids(items.length), { mode: "replace", respectLocked: true }));
      expect(r.created.map((i) => [i.day, i.slot, i.ref])).toEqual(
        [...items].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)).map((i) => [addDays(nextMon, toDayNumber(i.day) - toDayNumber(mon)), i.slot, i.ref]),
      );
      expect(r.created.every((i) => i.locked === undefined)).toBe(true);
      expect(r.items).toHaveLength(items.length * 2);
    }), { seed: 20261111, numRuns: 100 });
  });

  it("never removes a locked item when respectLocked, whatever the mode", () => {
    fc.assert(fc.property(plan, fc.constantFrom("add" as const, "replace" as const), (raw, mode) => {
      const items = raw.map((r, i) => item(`o${i}`, addDays(mon, r.offset), r.slot, r.ref, r.locked));
      const t = value(weekToTemplate(items, mon, "n", "t"));
      const r = value(applyTemplate(t, items, mon, ids(items.length), { mode, respectLocked: true }));
      for (const locked of items.filter((i) => i.locked === true)) expect(r.items).toContain(locked);
    }), { seed: 20261112, numRuns: 100 });
  });
});
