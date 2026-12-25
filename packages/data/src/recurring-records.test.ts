import { describe, expect, it } from "vitest";
import { createQuantity, createRecurringMeal, isIsoDate, type RecurringMeal } from "@sinew/domain";
import { RECURRING_COLLECTION_SCHEMAS, recurringMealFromData, recurringMealToData } from "./recurring-records";
import { validateRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { stamp, uuid } from "./test-support/fixtures";

const grams = (n: number) => {
  const q = createQuantity(n, "g");
  if (!q.ok) throw new Error(q.error);
  return q.value;
};
const day = (s: string) => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const rule = (): RecurringMeal => {
  const made = createRecurringMeal({
    id: uuid(1),
    name: "Work breakfast",
    slot: "breakfast",
    weekdays: [0, 2, 4],
    refs: [{ kind: "food", foodId: uuid(2), quantity: grams(60) }, { kind: "recipe", recipeId: uuid(3), servings: 1 }],
    paused: true,
    skipped: [day("2026-12-28")],
  });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const rec = (data: unknown) => ({ collection: "recurring_meals", id: uuid(1), data, hlc: stamp(1), deleted: false });

describe("recurring meals: round trip through createRecurringMeal", () => {
  it("comes back equal after JSON", () => {
    expect(recurringMealFromData(JSON.parse(JSON.stringify(recurringMealToData(rule()))))).toEqual({ ok: true, value: rule() });
  });
  it("reads a record without paused/skipped as active with no skips", () => {
    const data = { ...(recurringMealToData(rule()) as Record<string, unknown>) };
    delete data["paused"];
    delete data["skipped"];
    const read = recurringMealFromData(data);
    expect(read.ok && [read.value.paused, read.value.skipped]).toEqual([false, []]);
  });
  it("ignores unknown fields", () => {
    expect(recurringMealFromData({ ...(recurringMealToData(rule()) as Record<string, unknown>), extra: 1 }).ok).toBe(true);
  });
  it.each([
    ["no weekday", { weekdays: [] }],
    ["a weekday out of the week", { weekdays: [7] }],
    ["nothing to eat", { refs: [] }],
    ["a zero quantity", { refs: [{ kind: "food", foodId: uuid(2), quantity: { amount: 0, unit: "g" } }] }],
    ["a skipped day that is no date", { skipped: ["tomorrow"] }],
  ])("sets aside a rule with %s", (_name, patch) => {
    const read = recurringMealFromData({ ...(recurringMealToData(rule()) as Record<string, unknown>), ...patch });
    expect(read.ok).toBe(false);
  });
  it("is registered as recurring_meals and reaches the gate of the store", () => {
    expect(Object.keys(RECURRING_COLLECTION_SCHEMAS)).toEqual(["recurring_meals"]);
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).toContain("recurring_meals");
    expect(validateRecord(rec(recurringMealToData(rule())), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(rec({ ...(recurringMealToData(rule()) as Record<string, unknown>), weekdays: [] }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
  });
});
