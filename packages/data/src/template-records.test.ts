import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createQuantity, createWeekTemplate, type WeekTemplate } from "@sinew/domain";
import { validateRecord } from "./record";
import { TEMPLATE_COLLECTION_SCHEMAS, weekTemplateFromData, weekTemplateToData } from "./template-records";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { stamp, uuid } from "./test-support/fixtures";

const grams = (n: number) => {
  const q = createQuantity(n, "g");
  if (!q.ok) throw new Error(q.error);
  return q.value;
};
const template = (patch: Partial<Parameters<typeof createWeekTemplate>[0]> = {}): WeekTemplate => {
  const made = createWeekTemplate({
    id: uuid(1),
    name: "Cutting week",
    entries: [
      { offset: 0, slot: "lunch", ref: { kind: "food", foodId: uuid(2), quantity: grams(150) } },
      { offset: 6, slot: "dinner", ref: { kind: "recipe", recipeId: uuid(3), servings: 1.5 } },
    ],
    ...patch,
  });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const rec = (data: unknown) => ({ collection: "week_templates", id: uuid(1), data, hlc: stamp(1), deleted: false });

describe("week templates: round trip through createWeekTemplate", () => {
  it("comes back equal after JSON", () => {
    const t = template();
    expect(weekTemplateFromData(JSON.parse(JSON.stringify(weekTemplateToData(t))))).toEqual({ ok: true, value: t });
  });

  it("holds for generated templates", () => {
    const entry = fc.record({ offset: fc.integer({ min: 0, max: 6 }), slot: fc.string({ minLength: 1, maxLength: 10 }).filter((s) => s.trim() === s && s !== ""), amount: fc.double({ min: 0.001, max: 4000, noNaN: true }) });
    fc.assert(fc.property(fc.array(entry, { minLength: 1, maxLength: 8 }), (entries) => {
      const t = template({ entries: entries.map((e) => ({ offset: e.offset, slot: e.slot, ref: { kind: "food" as const, foodId: uuid(9), quantity: grams(e.amount) } })) });
      expect(weekTemplateFromData(JSON.parse(JSON.stringify(weekTemplateToData(t))))).toEqual({ ok: true, value: t });
    }), { seed: 20261113, numRuns: 100 });
  });

  it("writes no ids of plan items, dates or locks", () => {
    expect(JSON.stringify(weekTemplateToData(template()))).not.toMatch(/locked|2026-/);
  });
});

describe("week templates: hostile data is refused with one line", () => {
  const good = weekTemplateToData(template()) as Record<string, unknown>;
  const entry = (patch: object) => ({ offset: 0, slot: "lunch", ref: { kind: "food", foodId: uuid(2), quantity: { amount: 100, unit: "g" } }, ...patch });
  it.each([
    ["an empty name", { name: "  " }],
    ["no entries", { entries: [] }],
    ["entries that are not a list", { entries: "all" }],
    ["an offset after Sunday", { entries: [entry({ offset: 7 })] }],
    ["a fractional offset", { entries: [entry({ offset: 0.5 })] }],
    ["an empty slot", { entries: [entry({ slot: "" })] }],
    ["a food of zero quantity", { entries: [entry({ ref: { kind: "food", foodId: uuid(2), quantity: { amount: 0, unit: "g" } } })] }],
    ["an unknown unit", { entries: [entry({ ref: { kind: "food", foodId: uuid(2), quantity: { amount: 1, unit: "cup" } } })] }],
    ["a recipe of zero servings", { entries: [entry({ ref: { kind: "recipe", recipeId: uuid(3), servings: 0 } })] }],
    ["an unknown kind of reference", { entries: [entry({ ref: { kind: "drink", id: uuid(2) } })] }],
    ["an uppercase id", { id: uuid(255).toUpperCase() }],
  ])("%s", (_l, patch) => {
    const read = weekTemplateFromData({ ...good, ...patch });
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.error.includes("\n")).toBe(false);
  });

  it("refuses what is not an object", () => {
    expect(weekTemplateFromData(null).ok).toBe(false);
    expect(weekTemplateFromData("t").ok).toBe(false);
  });

  it("ignores fields written by a newer version", () => {
    expect(weekTemplateFromData({ ...good, future: 1 })).toEqual({ ok: true, value: template() });
  });
});

describe("week templates: the collection", () => {
  it("is registered as week_templates, one record per template, and reaches the gate of the store", () => {
    expect(Object.keys(TEMPLATE_COLLECTION_SCHEMAS)).toEqual(["week_templates"]);
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).toContain("week_templates");
    const good = weekTemplateToData(template());
    expect(validateRecord(rec(good), TEMPLATE_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(rec(good), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    const bad = validateRecord(rec({ ...(good as object), name: "" }), TEMPLATE_COLLECTION_SCHEMAS);
    expect(bad.ok).toBe(false);
  });
});
