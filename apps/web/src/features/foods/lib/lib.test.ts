import type { FoodPrice } from "@sinew/data";
import { createFood, createMoney, createPrice, createQuantity, createRecipe, type Food, type NutrientKey, type Price } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { clearDraft, hasDraft, readDraft, writeDraft } from "./draft";
import { buildFood, buildPrice, changedFields, emptyForm, formFromFood, missingNutrients, sameForm, type FoodForm } from "./food-form";
import { formatAmount, formatMoney, localIsoDate, minorToText, nutritionLine, parseDecimal, parseMinorUnits } from "./numbers";
import { buildRecipe, emptyRecipeForm, previewRecipe, sameRecipeForm, unitsFor, type RecipeForm } from "./recipe-form";
import { summarizeRecipe } from "./recipe-totals";

const ID = "00000000-0000-4000-8000-000000000001";
const q = (amount: number, unit: "g" | "kg" | "ml" | "l" | "piece" | "pack") => {
  const made = createQuantity(amount, unit);
  if (!made.ok) throw new Error("bad quantity");
  return made.value;
};
type Patch = Omit<Partial<FoodForm>, "per100"> & { per100?: Partial<Record<NutrientKey, string>> };
const withValues = (patch: Patch): FoodForm => {
  const base = emptyForm();
  return { ...base, name: "Riso", ...patch, per100: { ...base.per100, ...patch.per100 } };
};
const problemsOf = (form: FoodForm) => {
  const built = buildFood(form, ID);
  return built.ok ? [] : built.error.map((p) => `${p.field}:${p.code}`);
};

describe("numbers", () => {
  it("reads decimals with a comma or a point and refuses everything else; empty is not zero", () => {
    expect(parseDecimal("")).toEqual({ kind: "empty" });
    expect(parseDecimal("   ")).toEqual({ kind: "empty" });
    expect(parseDecimal("12,5")).toEqual({ kind: "number", value: 12.5 });
    expect(parseDecimal(".5")).toEqual({ kind: "number", value: 0.5 });
    expect(parseDecimal("0")).toEqual({ kind: "number", value: 0 });
    expect(parseDecimal("-3")).toEqual({ kind: "invalid", reason: "negative" });
    for (const bad of ["abc", "1e3", "1.000,5", "12abc", "+5", "--1", "1,2,3"]) expect(parseDecimal(bad), bad).toMatchObject({ kind: "invalid" });
  });

  it("turns a typed price into whole cents without floating point, and refuses a third decimal", () => {
    expect(parseMinorUnits("")).toEqual({ kind: "empty" });
    expect(parseMinorUnits("2,30")).toEqual({ kind: "minor", minor: 230 });
    expect(parseMinorUnits("2.3")).toEqual({ kind: "minor", minor: 230 });
    expect(parseMinorUnits("0,07")).toEqual({ kind: "minor", minor: 7 });
    expect(parseMinorUnits("19")).toEqual({ kind: "minor", minor: 1900 });
    expect(parseMinorUnits("1.15")).toEqual({ kind: "minor", minor: 115 });
    for (const bad of ["2,305", "-1", "1e3", "abc", "2,"]) expect(parseMinorUnits(bad), bad).toEqual({ kind: "invalid" });
    expect(minorToText(230)).toBe("2.30");
    expect(minorToText(199)).toBe("1.99");
    expect(minorToText(200)).toBe("2");
  });

  it("formats for the language and never prints an unknown value as 0", () => {
    expect(formatAmount(1234.5, "it", 1)).toBe("1234,5");
    expect(formatAmount(1234.5, "en", 1)).toBe("1,234.5");
    expect(formatMoney(230, "EUR", "en")).toBe("€2.30");
    expect(nutritionLine({ kcal: 350, protein: null, carbs: 72 }, "it", "?")).toBe("350\u00a0kcal · P\u00a0? · C\u00a072 · G\u00a0?");
    expect(localIsoDate(new Date(2026, 9, 28, 23, 59).getTime())).toBe("2026-10-28");
  });
});

describe("food form", () => {
  it("builds a food where an empty field is null, a typed zero is zero, and the barcode has one spelling", () => {
    const built = buildFood(withValues({ brand: " Marca ", barcode: "036000291452", per100: { kcal: "350", protein: "0", carbs: "78,5" } }), ID);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.value.per100).toEqual({ kcal: 350, protein: 0, carbs: 78.5, fat: null, fibre: null, sugars: null, saturated: null, salt: null });
    expect(built.value.barcode).toBe("0036000291452");
    expect(built.value.brand).toBe("Marca");
    expect(built.value.source).toBe("user");
    expect(built.value.confirmed).toBe(true);
  });

  it("names the field of each refusal", () => {
    expect(problemsOf(withValues({ name: "  " }))).toEqual(["name:required"]);
    expect(problemsOf(withValues({ name: "x".repeat(121) }))).toEqual(["name:too-long"]);
    expect(problemsOf(withValues({ per100: { kcal: "abc", fat: "-1" } }))).toEqual(["kcal:not-a-number", "fat:negative"]);
    expect(problemsOf(withValues({ barcode: "80012x" }))).toEqual(["barcode:barcode-digits"]);
    expect(problemsOf(withValues({ barcode: "12345" }))).toEqual(["barcode:barcode-length"]);
    expect(problemsOf(withValues({ barcode: "8001234567890" }))).toEqual(["barcode:barcode-check"]);
    expect(problemsOf(withValues({ per100: { protein: "60", carbs: "60" } }))).toEqual(["form:macros-exceed"]);
    expect(problemsOf(withValues({ per100: { kcal: "950" } }))).toEqual(["form:nutrient-range"]);
    expect(problemsOf(withValues({ description: "x".repeat(501) }))).toEqual(["description:description-long"]);
  });

  it("refuses a size of zero or in a unit of another basis, on the right field", () => {
    expect(problemsOf(withValues({ piece: { amount: 0, unit: "g" } }))).toEqual(["piece:size"]);
    expect(problemsOf(withValues({ pack: { amount: 1, unit: "l" } }))).toEqual(["pack:size"]);
    expect(problemsOf(withValues({ basis: "ml", pack: { amount: 1, unit: "l" } }))).toEqual([]);
  });

  it("round-trips a stored food through the form without inventing a value", () => {
    const made = createFood({ id: ID, name: "Latte", basis: "ml", per100: { kcal: 46, protein: 3.4, fat: null }, source: "open-food-facts", confirmed: false, packSize: q(1, "l"), aisle: "dairy", aisleBy: "ai", description: "intero" });
    if (!made.ok) throw new Error("bad food");
    const form = formFromFood(made.value, undefined);
    expect(form.per100.fat).toBe("");
    expect(form.pricePer).toEqual({ amount: 1, unit: "l" });
    const back = buildFood(form, ID);
    expect(back.ok && back.value).toEqual(made.value);
    expect(missingNutrients(form)).toEqual(["carbs", "fat", "fibre", "sugars", "saturated", "salt"]);
  });

  it("keeps the meal role and the portion range through the form, and refuses half a range or an inverted one", () => {
    const made = createFood({ id: ID, name: "Riso", basis: "g", per100: { kcal: 130 }, source: "user", role: "C", portion: { min: q(60, "g"), max: q(120, "g") } });
    if (!made.ok) throw new Error("bad food");
    const form = formFromFood(made.value, undefined);
    expect(form).toMatchObject({ role: "C", portionMin: "60", portionMax: "120", portionUnit: null });
    expect(buildFood(form, ID)).toEqual({ ok: true, value: made.value });
    expect(problemsOf(withValues({ role: "P", portionMin: "80", portionMax: "" }))).toEqual(["portion:portion"]);
    expect(problemsOf(withValues({ portionMin: "200", portionMax: "100" }))).toEqual(["portion:portion"]);
    expect(problemsOf(withValues({ portionMin: "0", portionMax: "10" }))).toEqual(["portion:portion"]);
    // A role without a range is fine: the filling uses the prudent range of the role and says so.
    const roleOnly = buildFood(withValues({ role: "V" }), ID);
    expect(roleOnly.ok && [roleOnly.value.role, roleOnly.value.portion]).toEqual(["V", null]);
    expect(sameForm(form, { ...form, role: "P" })).toBe(false);
  });

  it("tells a changed form from the same one, whatever the key order", () => {
    const a = withValues({ per100: { kcal: "1" } });
    expect(sameForm(a, { ...a, per100: { ...a.per100 } })).toBe(true);
    expect(sameForm(a, withValues({ per100: { kcal: "2" } }))).toBe(false);
    expect(sameForm(a, { ...a, piece: { amount: 0, unit: "g" } })).toBe(false);
  });

  it("keeps a stored price untouched unless it was changed, and types a new one as the person's own", () => {
    const money = createMoney(199, "EUR");
    const per = createQuantity(1, "kg");
    if (!money.ok || !per.ok) throw new Error("bad price");
    const estimate = createPrice(money.value, per.value, "ai-estimate", "2026-09-01" as never, false);
    if (!estimate.ok) throw new Error("bad price");
    const stored: FoodPrice = { id: ID, foodId: ID, price: estimate.value as Price };
    const unchanged = buildPrice(withValues({ priceAmount: "1.99" }), "2026-10-28", stored);
    expect(unchanged.ok && unchanged.value).toBe(stored.price);
    expect(unchanged.ok && unchanged.value?.source).toBe("ai-estimate");
    const changed = buildPrice(withValues({ priceAmount: "2,10" }), "2026-10-28", stored);
    expect(changed.ok && changed.value).toMatchObject({ source: "user", confirmed: true, asOf: "2026-10-28", money: { minor: 210, currency: "EUR" } });
    expect(buildPrice(withValues({ priceAmount: "" }), "2026-10-28", stored)).toEqual({ ok: true, value: null });
    expect(buildPrice(withValues({ priceAmount: "2,305" }), "2026-10-28", undefined)).toEqual({ ok: false, error: [{ field: "price", code: "price" }] });
  });
});

describe("changedFields (SNW-341)", () => {
  it("names the text fields a capture changed, and nothing else", () => {
    const before = emptyForm();
    const after = { ...before, name: "Pasta", per100: { ...before.per100, kcal: "350", salt: "0,01" } };
    expect(changedFields(before, after)).toEqual(["name", "per100.kcal", "per100.salt"]);
    expect(changedFields(after, after)).toEqual([]);
  });
});

describe("recipe form", () => {
  const row = (rowId: string, foodId: string, amount: number | null, unit: "g" | "kg" = "g") => ({ rowId, foodId, quantity: amount === null ? null : { amount, unit } });
  const form = (patch: Partial<RecipeForm>): RecipeForm => ({ ...emptyRecipeForm(), name: "Ricetta", ...patch });

  it("names the field of each refusal, and the row of a bad quantity", () => {
    const problems = (f: RecipeForm) => {
      const built = buildRecipe(f, ID);
      return built.ok ? [] : built.error.map((p) => `${p.field}:${p.code}${p.rowId === undefined ? "" : `@${p.rowId}`}`);
    };
    expect(problems(form({ name: "", servings: "1,5", ingredients: [] }))).toEqual(["name:required", "servings:servings", "ingredients:no-ingredients"]);
    expect(problems(form({ ingredients: [row("a", ID, 100), row("b", ID, null), row("c", ID, 0)] }))).toEqual(["ingredients:quantity@b", "ingredients:quantity@c"]);
    expect(problems(form({ time: "0", ingredients: [row("a", ID, 100)] }))).toEqual(["time:time"]);
    expect(problems(form({ ingredients: [row("a", ID, 100)], servings: "2", time: "30", method: " mescola " }))).toEqual([]);
  });

  it("carries the role and the range of servings both ways, and names the field of a bad range", () => {
    const built = buildRecipe(form({ ingredients: [row("a", ID, 100)], role: "P", portionMin: "0,5", portionMax: "2" }), ID);
    if (!built.ok) throw new Error("expected a recipe");
    expect(built.value.role).toBe("P");
    expect(built.value.portion).toEqual({ min: 0.5, max: 2 });
    const plain = buildRecipe(form({ ingredients: [row("a", ID, 100)] }), ID);
    expect(plain.ok && "role" in plain.value).toBe(false);
    expect(plain.ok && "portion" in plain.value).toBe(false);
    const problems = (patch: Partial<RecipeForm>): string[] => {
      const r = buildRecipe(form({ ingredients: [row("a", ID, 100)], ...patch }), ID);
      return r.ok ? [] : r.error.map((p) => `${p.field}:${p.code}`);
    };
    expect(problems({ portionMin: "3", portionMax: "1" })).toEqual(["portion:portion"]);
    expect(problems({ portionMin: "1" })).toEqual(["portion:portion"]);
    expect(problems({ portionMin: "1", portionMax: "200" })).toEqual(["portion:portion"]);
    expect(problems({ portionMin: "0", portionMax: "2" })).toEqual(["portion:portion"]);
    expect(sameRecipeForm(form({ role: "P" }), form({ role: "C" }))).toBe(false);
  });

  it("is the same recipe when only the ids of the rows differ", () => {
    const a = form({ ingredients: [row("a", ID, 100)] });
    expect(sameRecipeForm(a, form({ ingredients: [row("zzz", ID, 100)] }))).toBe(true);
    expect(sameRecipeForm(a, form({ ingredients: [row("a", ID, 101)] }))).toBe(false);
  });

  it("offers pieces and packs only when the food says what they are", () => {
    const base = { id: ID, name: "Uovo", basis: "g" as const, per100: { kcal: 143 }, source: "user" as const };
    const plain = createFood(base);
    const sized = createFood({ ...base, pieceSize: q(60, "g"), packSize: q(360, "g") });
    if (!plain.ok || !sized.ok) throw new Error("bad food");
    expect(unitsFor(plain.value)).toEqual(["g", "kg"]);
    expect(unitsFor(sized.value)).toEqual(["g", "kg", "piece", "pack"]);
  });

  it("counts the rows it can and leaves out the rest, without throwing on a quantity of zero", () => {
    const made = createFood({ id: ID, name: "Riso", basis: "g", per100: { kcal: 350 }, source: "user" });
    if (!made.ok) throw new Error("bad food");
    const foods = new Map([[ID, made.value]]);
    expect(previewRecipe(form({ ingredients: [row("a", ID, 0)] }), foods)).toBeNull();
    expect(previewRecipe(form({ ingredients: [row("a", "00000000-0000-4000-8000-000000000009", 100)] }), foods)).toBeNull();
    expect(previewRecipe(form({ servings: "abc", ingredients: [row("a", ID, 100)] }), foods)?.servings).toBe(1);
  });
});

describe("recipe totals", () => {
  const foodOf = (id: string, name: string, per100: Partial<Record<NutrientKey, number | null>>, extra: { piece?: number } = {}): Food => {
    const made = createFood({ id, name, basis: "g", per100, source: "user", ...(extra.piece === undefined ? {} : { pieceSize: q(extra.piece, "g") }) });
    if (!made.ok) throw new Error("bad food");
    return made.value;
  };
  const A = "00000000-0000-4000-8000-0000000000a1";
  const B = "00000000-0000-4000-8000-0000000000b2";
  const recipeOf = (servings: number, ingredients: { foodId: string; amount: number; unit?: "g" | "kg" | "piece" }[]) => {
    const made = createRecipe({ id: ID, name: "R", servings, ingredients: ingredients.map((i) => ({ foodId: i.foodId, quantity: q(i.amount, i.unit ?? "g") })) });
    if (!made.ok) throw new Error("bad recipe");
    return made.value;
  };

  it("adds grams x per-100 / 100 and divides by the servings, as two independent routes agree", () => {
    const foods = new Map([[A, foodOf(A, "Pasta", { kcal: 350, protein: 12, carbs: 72, fat: 1.5 })], [B, foodOf(B, "Olio", { kcal: 884, protein: 0, carbs: 0, fat: 100 })]]);
    const summary = summarizeRecipe(recipeOf(4, [{ foodId: A, amount: 320 }, { foodId: B, amount: 25, unit: "g" }]), foods, new Map());
    expect(summary.kind).toBe("ready");
    if (summary.kind !== "ready") return;
    // Route 1: totals first, then per serving.
    const kcal = (320 * 350 + 25 * 884) / 100;
    expect(summary.nutrients.total.kcal.total).toBeCloseTo(kcal, 9);
    expect(summary.nutrients.perServing.kcal.total).toBeCloseTo(kcal / 4, 9);
    // Route 2: per serving ingredient by ingredient.
    expect(summary.nutrients.perServing.fat.total).toBeCloseTo((320 / 4) * 0.015 + (25 / 4) * 1, 9);
    expect(summary.nutrients.perServing.protein.total).toBeCloseTo((320 / 4) * 0.12, 9);
    expect(summary.missing).toEqual([]);
    expect(summary.cost?.cost).toBeNull();
  });

  it("flags the nutrients an ingredient does not state, even the energy the domain coverage cannot see", () => {
    const foods = new Map([[A, foodOf(A, "Pasta", { kcal: 350, protein: 12, carbs: 72, fat: 1.5 })], [B, foodOf(B, "Mistero", { kcal: null, protein: 10 })]]);
    const summary = summarizeRecipe(recipeOf(1, [{ foodId: A, amount: 100 }, { foodId: B, amount: 100 }]), foods, new Map());
    if (summary.kind !== "ready") throw new Error("expected a total");
    expect(summary.missing).toEqual([{ foodId: B, name: "Mistero", keys: ["kcal", "carbs", "fat"] }]);
    expect(summary.incomplete.has("kcal")).toBe(true);
    expect(summary.incomplete.has("protein")).toBe(false);
    expect(summary.nutrients.total.kcal.total).toBe(350);
  });

  it("converts pieces through the declared size, and refuses to count pieces of a food without one", () => {
    const sized = new Map([[A, foodOf(A, "Uovo", { kcal: 143 }, { piece: 60 })]]);
    const ok = summarizeRecipe(recipeOf(1, [{ foodId: A, amount: 2, unit: "piece" }]), sized, new Map());
    expect(ok.kind === "ready" && ok.nutrients.total.kcal.total).toBeCloseTo(2 * 60 * 1.43, 9);
    const bare = new Map([[A, foodOf(A, "Uovo", { kcal: 143 })]]);
    expect(summarizeRecipe(recipeOf(1, [{ foodId: A, amount: 2, unit: "piece" }]), bare, new Map())).toEqual({ kind: "blocked", foodIds: [A] });
    expect(summarizeRecipe(null, bare, new Map())).toEqual({ kind: "empty" });
  });
});

describe("drafts", () => {
  const Schema = z.object({ text: z.string() });

  it("keeps and returns what was written, and forgets it on request", () => {
    expect(readDraft("/x", Schema)).toBeNull();
    writeDraft("/x", { text: "hello" });
    expect(hasDraft("/x")).toBe(true);
    expect(readDraft("/x", Schema)).toEqual({ text: "hello" });
    clearDraft("/x");
    expect(hasDraft("/x")).toBe(false);
  });

  it("drops a draft that is not text, not JSON or not the right shape", () => {
    localStorage.setItem("sinew.draft./x", "{oops");
    expect(readDraft("/x", Schema)).toBeNull();
    localStorage.setItem("sinew.draft./x", JSON.stringify({ text: 5 }));
    expect(readDraft("/x", Schema)).toBeNull();
    expect(hasDraft("/x")).toBe(false);
  });

  it("works without storage: nothing throws, nothing is kept", () => {
    const blocked = new Proxy(localStorage, { get: () => () => { throw new Error("blocked"); } });
    const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { value: blocked, configurable: true });
    try {
      expect(() => writeDraft("/x", { text: "a" })).not.toThrow();
      expect(readDraft("/x", Schema)).toBeNull();
      expect(hasDraft("/x")).toBe(false);
      expect(() => clearDraft("/x")).not.toThrow();
    } finally {
      if (original !== undefined) Object.defineProperty(globalThis, "localStorage", original);
    }
  });
});
