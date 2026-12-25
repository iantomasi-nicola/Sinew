import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createFood, type Food, type FoodInput } from "./food";
import { findDuplicates, importOffProduct, normalizeBarcode, normalizeName, offToFoodInput, type OffImages, type OffNutrients, type OffProduct } from "./offmap";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}

// Synthetic data only: made-up products, made-up codes with a correct check digit.
const EAN13 = "8000000000019";
const EAN8 = "12345670";
const NONE: OffNutrients = { energyKcal: null, energyKj: null, protein: null, carbs: null, fat: null, fibre: null, sugars: null, saturated: null, salt: null, sodium: null };
type Over = Partial<Omit<OffProduct, "nutrients">> & { nutrients?: Partial<OffNutrients> };
const product = (over: Over = {}): OffProduct => {
  const { nutrients, ...rest } = over;
  return { code: EAN13, name: "Pasta test", brand: "Acme", basis: "g", servingAmount: null, packAmount: null, ...rest, nutrients: { ...NONE, energyKcal: 350, protein: 12, carbs: 70, fat: 2, ...nutrients } };
};
const input = (p: OffProduct): FoodInput => value(offToFoodInput(p, "f1")).input;

/** Independent route for the check digit: the digit that makes the weighted sum a multiple of 10, searched by trying all ten. */
function withCheckDigit(body: string): string {
  for (let d = 0; d < 10; d++) {
    const all = body + String(d);
    const sum = [...all].reverse().reduce((s, ch, i) => s + Number(ch) * (i % 2 === 0 ? 1 : 3), 0);
    if (sum % 10 === 0) return all;
  }
  throw new Error("unreachable");
}

describe("normalizeBarcode", () => {
  it("keeps a valid EAN-13 and EAN-8", () => {
    expect(value(normalizeBarcode(EAN13))).toBe(EAN13);
    expect(value(normalizeBarcode(EAN8))).toBe(EAN8);
  });

  it("turns UPC-A (12 digits) into EAN-13 with a leading zero", () => {
    expect(value(normalizeBarcode("036000291452"))).toBe("0036000291452");
  });

  it("restores leading zeros that OFF dropped, and unwraps a GTIN-14 that starts with zero", () => {
    expect(value(normalizeBarcode("36000291452"))).toBe("0036000291452");
    expect(value(normalizeBarcode("00036000291452"))).toBe("0036000291452");
  });

  it("keeps a real GTIN-14 as it is", () => {
    const gtin = withCheckDigit("1800000000011");
    expect(value(normalizeBarcode(gtin))).toBe(gtin);
  });

  it("ignores spaces and hyphens", () => {
    expect(value(normalizeBarcode(" 8000-0000 00019 "))).toBe(EAN13);
  });

  it.each([
    ["letters", "80000000000AB", "not-digits"],
    ["empty", "", "not-digits"],
    ["decimal text", "8000000000.11", "not-digits"],
    ["too short", "1234567", "bad-length"],
    ["too long", "123456789012345", "bad-length"],
    ["wrong check digit EAN-13", "8000000000018", "bad-check-digit"],
    ["wrong check digit EAN-8", "12345671", "bad-check-digit"],
  ] as const)("refuses %s", (_label, raw, error) => {
    const r = normalizeBarcode(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe(error);
  });

  it("property: a body with its computed check digit is accepted, any other last digit is refused", () => {
    fc.assert(fc.property(fc.stringMatching(/^[1-9]\d{11}$/), (body) => {
      const good = withCheckDigit(body);
      expect(value(normalizeBarcode(good))).toBe(good);
      const wrong = good.slice(0, -1) + String((Number(good.slice(-1)) + 1) % 10);
      expect(normalizeBarcode(wrong).ok).toBe(false);
    }), { numRuns: 300 });
  });

  it("property: normalising twice changes nothing, and never throws on any text", () => {
    fc.assert(fc.property(fc.string({ maxLength: 40 }), (raw) => {
      const once = normalizeBarcode(raw);
      if (once.ok) expect(value(normalizeBarcode(once.value))).toBe(once.value);
    }), { numRuns: 500 });
  });
});

describe("offToFoodInput", () => {
  it("maps the values per 100 g, credits Open Food Facts and normalises the barcode", () => {
    const r = value(offToFoodInput(product({ code: "036000291452", nutrients: { fibre: 3, sugars: 2.5, saturated: 0.5, salt: 0.01 } }), "f1"));
    expect(r.input).toMatchObject({
      id: "f1", name: "Pasta test", brand: "Acme", basis: "g", barcode: "0036000291452", source: "open-food-facts", confirmed: true,
      per100: { kcal: 350, protein: 12, carbs: 70, fat: 2, fibre: 3, sugars: 2.5, saturated: 0.5, salt: 0.01 },
    });
    expect(r.derived).toEqual([]);
    expect(r.discarded).toEqual([]);
  });

  it("a nutrient the product does not state stays null, and a stated 0 stays 0", () => {
    const f = input(product({ nutrients: { fibre: 0 } }));
    expect(f.per100.fibre).toBe(0);
    expect(f.per100.sugars).toBeNull();
    expect(f.per100.saturated).toBeNull();
    expect(f.per100.salt).toBeNull();
  });

  it("salt from sodium x 2.5 only when salt is missing, and says so", () => {
    const fromSodium = value(offToFoodInput(product({ nutrients: { sodium: 0.4 } }), "f1"));
    expect(fromSodium.input.per100.salt).toBe(1);
    expect(fromSodium.derived).toEqual(["salt-from-sodium"]);
    const both = value(offToFoodInput(product({ nutrients: { salt: 1.2, sodium: 9 } }), "f1"));
    expect(both.input.per100.salt).toBe(1.2);
    expect(both.derived).toEqual([]);
    expect(input(product({ nutrients: { sodium: 0 } })).per100.salt).toBe(0);
  });

  describe("carbohydrates: with the fibre inside (US label) or without", () => {
    const carbsOf = (nutrients: Partial<OffNutrients>, countries?: readonly string[]) => {
      const r = value(offToFoodInput(product({ nutrients, ...(countries === undefined ? {} : { countries }) }), "f1"));
      return { carbs: r.input.per100.carbs, fibre: r.input.per100.fibre, kcal: r.input.per100.kcal, derived: r.derived, discarded: r.discarded, confirmed: r.input.confirmed };
    };
    const US = ["en:united-states"];

    it("a US total alone loses its fibre, and says so; fibre and energy stay", () => {
      // By hand, label of 38 g: total 15 g, fibre 6 g. Per 100 g: 1500/38 and 600/38; net = 900/38 = 23.684.
      const r = carbsOf({ carbs: null, carbsTotal: 1500 / 38, fibre: 600 / 38, sugars: 0 });
      expect(r).toMatchObject({ carbs: 23.684, kcal: 350, derived: ["carbs-net-of-fibre"], confirmed: true });
      expect(r.fibre).toBeCloseTo(15.789, 3);
    });

    it("the same figure in both fields is the label's total copied in both (as real US products have it)", () => {
      expect(carbsOf({ carbs: 39.474, carbsTotal: 39.474, fibre: 15.789, sugars: 0 })).toMatchObject({ carbs: 23.685, derived: ["carbs-net-of-fibre"] });
    });

    it("a net smaller than the total is already without fibre: it is not taken away twice", () => {
      expect(carbsOf({ carbs: 23.7, carbsTotal: 39.5, fibre: 15.8 })).toMatchObject({ carbs: 23.7, derived: [], confirmed: true });
    });

    it("no fibre stated: nothing is taken away, and the net is declared unknown", () => {
      expect(carbsOf({ carbs: null, carbsTotal: 40, fibre: null })).toMatchObject({ carbs: 40, fibre: null, derived: ["carbs-net-unknown"], confirmed: true });
    });

    it("a stated 0 g of fibre is a fact, not a missing value: the total is the net, with nothing to say", () => {
      expect(carbsOf({ carbs: null, carbsTotal: 40, fibre: 0 }, US)).toMatchObject({ carbs: 40, fibre: 0, derived: [], confirmed: true });
      expect(carbsOf({ carbs: 40, fibre: 0 }, US)).toMatchObject({ carbs: 40, derived: [], confirmed: true });
    });

    it.each([
      ["more fibre than total", { carbsTotal: 10, fibre: 12 }],
      ["sugars that would not fit in what is left", { carbsTotal: 10, fibre: 6, sugars: 8 }],
    ])("figures that do not add up are not used to subtract: %s", (_label, nutrients) => {
      expect(carbsOf({ carbs: null, ...nutrients })).toMatchObject({ carbs: 10, derived: ["carbs-net-unknown"], confirmed: true });
    });

    it("a food that is all fibre has 0 g of net carbohydrates, and a total of 0 stays 0", () => {
      expect(carbsOf({ carbs: null, carbsTotal: 80, fibre: 80 })).toMatchObject({ carbs: 0, derived: ["carbs-net-of-fibre"] });
      expect(carbsOf({ carbs: null, carbsTotal: 0, fibre: null })).toMatchObject({ carbs: 0, derived: [] });
    });

    it("an unusable total is ignored when there is a net, reported when there is nothing else", () => {
      expect(carbsOf({ carbs: 30, carbsTotal: -1, fibre: 5 })).toMatchObject({ carbs: 30, derived: [], discarded: [] });
      expect(carbsOf({ carbs: null, carbsTotal: Number.NaN, fibre: 5 })).toMatchObject({ carbs: null, derived: [], discarded: ["carbs"] });
      expect(carbsOf({ carbs: -3, carbsTotal: 30, fibre: 5 })).toMatchObject({ carbs: 25, derived: ["carbs-net-of-fibre"], discarded: [] });
    });

    it("an old US product (one figure, no total): the number is kept and the doubt declared, because a European label may be behind it", () => {
      expect(carbsOf({ carbs: 74.359, fibre: 10.256 }, US)).toMatchObject({ carbs: 74.359, derived: ["carbs-may-include-fibre"], confirmed: true });
      expect(carbsOf({ carbs: 74.359, fibre: null }, ["en:canada", "en:united-states"])).toMatchObject({ derived: ["carbs-may-include-fibre"] });
    });

    it.each([
      ["sold in Italy too", { carbs: 70, fibre: 3 }, ["en:italy", "en:united-states"]],
      ["countries unknown", { carbs: 70, fibre: 3 }, []],
      ["no carbohydrates at all", { carbs: 0, fibre: null }, US],
      ["carbohydrates not stated", { carbs: null, fibre: 3 }, US],
    ] as const)("no doubt is raised without a reason: %s", (_label, nutrients, countries) => {
      expect(carbsOf(nutrients, countries).derived).toEqual([]);
    });

    it("property: never negative, never above the stated figures, and net + fibre gives the total back (second route)", () => {
      const grams = fc.integer({ min: 0, max: 1000 }).map((n) => n / 10);
      fc.assert(fc.property(fc.option(grams), fc.option(grams), fc.option(grams), fc.option(grams), (carbs, carbsTotal, fibre, sugars) => {
        const r = carbsOf({ carbs, carbsTotal, fibre, sugars });
        if (carbs === null && carbsTotal === null) {
          expect(r.carbs).toBeNull();
          return;
        }
        expect(r.carbs).not.toBeNull();
        expect(r.carbs ?? -1).toBeGreaterThanOrEqual(0);
        expect(r.carbs ?? 0).toBeLessThanOrEqual((carbs ?? 0) > (carbsTotal ?? 0) ? (carbs ?? 0) : (carbsTotal ?? 0));
        if (r.derived.includes("carbs-net-of-fibre")) expect(((r.carbs ?? 0) + (fibre ?? 0) - (carbsTotal ?? 0)) ** 2).toBeLessThanOrEqual(0.1005 ** 2);
        if (fibre === null) expect(r.derived).not.toContain("carbs-net-of-fibre");
      }), { numRuns: 1000 });
    });
  });

  it("kJ becomes kcal (kJ / 4.184, one decimal) only when kcal is missing, and says so", () => {
    const r = value(offToFoodInput(product({ nutrients: { energyKcal: null, energyKj: 1500 } }), "f1"));
    expect(r.input.per100.kcal).toBe(358.5);
    expect(r.derived).toEqual(["kcal-from-kj"]);
    const both = value(offToFoodInput(product({ nutrients: { energyKcal: 350, energyKj: 9999 } }), "f1"));
    expect(both.input.per100.kcal).toBe(350);
    expect(both.derived).toEqual([]);
  });

  it("does not invent energy from the macros when the product gives neither kcal nor kJ", () => {
    const r = value(offToFoodInput(product({ nutrients: { energyKcal: null } }), "f1"));
    expect(r.input.per100.kcal).toBeNull();
    expect(r.input.confirmed).toBe(false);
  });

  it("a product with a name and no values is all null and unconfirmed, never a 0-kcal food", () => {
    const r = value(importOffProduct({ ...product(), nutrients: NONE }, "f1"));
    expect(Object.values(r.food.per100).every((v) => v === null)).toBe(true);
    expect(r.food.confirmed).toBe(false);
    expect(r.food.source).toBe("open-food-facts");
  });

  it("leaves negative and non-finite values unknown and reports them", () => {
    const r = value(offToFoodInput(product({ nutrients: { fibre: -1, sugars: Number.NaN, fat: Number.POSITIVE_INFINITY } }), "f1"));
    expect(r.input.per100.fibre).toBeNull();
    expect(r.input.per100.sugars).toBeNull();
    expect(r.input.per100.fat).toBeNull();
    expect([...r.discarded].sort()).toEqual(["fat", "fibre", "sugars"]);
  });

  it("takes the pack size and the serving in the basis unit; a drink is per 100 ml", () => {
    const r = value(offToFoodInput(product({ basis: "ml", packAmount: 330, servingAmount: 250 }), "f1"));
    expect(r.input.packSize).toMatchObject({ amount: 330, unit: "ml" });
    expect(r.servingSize).toMatchObject({ amount: 250, unit: "ml" });
    const none = value(offToFoodInput(product({ packAmount: 0, servingAmount: -5 }), "f1"));
    expect(none.input.packSize).toBeNull();
    expect(none.servingSize).toBeNull();
  });

  it("trims and caps the name, keeps hostile text as text, and refuses a missing name or a bad barcode", () => {
    const hostile = '"><img src=x onerror="alert(1)">';
    expect(input(product({ name: `  ${hostile}  ` })).name).toBe(hostile);
    expect(input(product({ name: "x".repeat(300) })).name).toHaveLength(120);
    expect(offToFoodInput(product({ name: null }), "f1")).toEqual({ ok: false, error: "missing-name" });
    expect(offToFoodInput(product({ name: "   " }), "f1")).toEqual({ ok: false, error: "missing-name" });
    expect(offToFoodInput(product({ code: "8000000000018" }), "f1")).toEqual({ ok: false, error: "invalid-barcode" });
  });

  it("an empty brand becomes null", () => {
    expect(value(importOffProduct(product({ brand: "  " }), "f1")).food.brand).toBeNull();
  });
});

describe("importOffProduct", () => {
  it("builds a Food through createFood and refuses impossible values as a whole", () => {
    expect(value(importOffProduct(product(), "f1")).food.per100.kcal).toBe(350);
    expect(importOffProduct(product({ nutrients: { protein: 80, carbs: 80 } }), "f1")).toEqual({ ok: false, error: "macros-exceed-100" });
    expect(importOffProduct(product({ nutrients: { energyKcal: 2000 } }), "f1")).toEqual({ ok: false, error: "invalid-nutrient" });
    expect(importOffProduct(product({ nutrients: { salt: 150 } }), "f1")).toEqual({ ok: false, error: "invalid-nutrient" });
  });

  it("property: any numbers at all give a Food or a named error, never an exception", () => {
    const num = fc.option(fc.oneof(fc.double({ noNaN: false }), fc.integer({ min: -10, max: 2000 })), { nil: null });
    fc.assert(fc.property(
      fc.record({ energyKcal: num, energyKj: num, protein: num, carbs: num, fat: num, fibre: num, sugars: num, saturated: num, salt: num, sodium: num }),
      fc.string({ maxLength: 200 }), fc.constantFrom("g" as const, "ml" as const), num, num,
      (nutrients, name, basis, pack, serving) => {
        const r = importOffProduct({ code: EAN13, name, brand: name, basis, nutrients, servingAmount: serving, packAmount: pack }, "f1");
        if (r.ok) {
          for (const v of Object.values(r.value.food.per100)) expect(v === null || (Number.isFinite(v) && v >= 0)).toBe(true);
        }
      },
    ), { numRuns: 500 });
  });
});

describe("normalizeName", () => {
  it("lower case, no accents, no punctuation, single spaces", () => {
    expect(normalizeName("  Caffè   D'Orzo — Bio! ")).toBe("caffe d orzo bio");
    expect(normalizeName("PÂTES  complètes")).toBe("pates completes");
  });
  it("is idempotent", () => {
    fc.assert(fc.property(fc.string({ maxLength: 60 }), (s) => normalizeName(normalizeName(s)) === normalizeName(s)), { numRuns: 300 });
  });
});

describe("findDuplicates", () => {
  const make = (over: Partial<FoodInput> & { id: string }): Food => value(createFood({ name: "Pasta test", brand: "Acme", basis: "g", per100: { kcal: 350, protein: 12, carbs: 70, fat: 2 }, source: "user", ...over }));
  const candidate = make({ id: "new", barcode: EAN13 });

  it("same barcode, even when written as UPC-A against EAN-13", () => {
    const other = make({ id: "a", name: "Something else", brand: null, per100: { kcal: 10 }, barcode: "0036000291452" });
    const upc = make({ id: "c", name: "Q", barcode: "0036000291452" });
    expect(findDuplicates(upc, [other]).map((m) => [m.food.id, m.reasons])).toEqual([["a", ["same-barcode"]]]);
  });

  it("same name and brand, ignoring case, accents, punctuation and word order", () => {
    const a = make({ id: "a", name: "PASTA, Test!" });
    const b = make({ id: "b", name: "test pasta" });
    const c = make({ id: "c", name: "Pasta test", brand: "Other" });
    const d = make({ id: "d", name: "Pasta test", brand: null });
    const r = findDuplicates({ ...candidate, barcode: null }, [a, b, c, d]);
    expect(r.map((m) => m.food.id)).toEqual(["a", "b", "d"]);
    expect(r.filter((m) => m.food.id !== "d").every((m) => m.reasons.includes("same-name-and-brand"))).toBe(true);
    // The same name where only one side has a brand is reported, with its own reason (a different brand is not).
    expect(r.find((m) => m.food.id === "d")?.reasons).toEqual(["same-name-brand-missing"]);
  });

  it("a food without brand matches another without brand", () => {
    const a = make({ id: "a", brand: null, per100: { kcal: 1 } });
    expect(findDuplicates(make({ id: "n", brand: null, per100: { kcal: 2 } }), [a]).map((m) => m.reasons)).toEqual([["same-name-and-brand"]]);
  });

  it("another name with the same four values counts only with the same brand and the same basis", () => {
    const same = make({ id: "a", name: "Fusilli", per100: { kcal: 351, protein: 12.2, carbs: 69.9, fat: 2 } });
    const otherBrand = make({ id: "b", name: "Fusilli", brand: "Zeta" });
    const noBrand = make({ id: "c", name: "Penne", brand: null });
    const drink = make({ id: "d", name: "Succo", basis: "ml" });
    const far = make({ id: "e", name: "Riso", per100: { kcal: 360, protein: 12, carbs: 70, fat: 2 } });
    const r = findDuplicates(candidate, [same, otherBrand, noBrand, drink, far]);
    expect(r.map((m) => [m.food.id, m.reasons])).toEqual([["a", ["same-values-and-brand"]]]);
  });

  it("an unknown value never matches an unknown value", () => {
    const a = make({ id: "a", name: "Aaa", per100: {} });
    const b = make({ id: "b", name: "Bbb", per100: {} });
    expect(findDuplicates(a, [b])).toEqual([]);
  });

  it("lists several reasons for one food, never itself, and does not change the list", () => {
    const twin = make({ id: "t", barcode: EAN13 });
    const self = make({ id: "new", barcode: EAN13 });
    const list = [twin, self];
    const r = findDuplicates(candidate, list);
    expect(r).toHaveLength(1);
    expect(r[0]?.reasons).toEqual(["same-barcode", "same-name-and-brand", "same-values-and-brand"]);
    expect(list).toEqual([twin, self]);
  });

  it("a name made only of punctuation matches nothing by name", () => {
    expect(findDuplicates(make({ id: "n", name: "???", per100: { kcal: 1 } }), [make({ id: "a", name: "!!!", per100: { kcal: 2 } })])).toEqual([]);
  });
});

describe("Nutri-Score from Open Food Facts", () => {
  const letterOf = (grade: string | null | undefined) => value(offToFoodInput(product(grade === undefined ? {} : { nutriScoreGrade: grade }), "f1"));

  it.each([["a", "a"], ["b", "b"], ["c", "c"], ["d", "d"], ["e", "e"], ["A", "a"], ["E", "e"], [" c ", "c"], ["D\n", "d"]] as const)("reads %j as the letter %s", (raw, grade) => {
    const r = letterOf(raw);
    expect(r.input.nutriScore).toMatchObject({ grade, source: "open-food-facts" });
    expect(r.ignored).toEqual([]);
  });

  it("ties the letter to the values it was imported with", () => {
    const r = letterOf("b");
    expect(r.input.nutriScore).toEqual({ grade: "b", source: "open-food-facts", readFrom: { basis: "g", per100: r.input.per100 } });
    const food = value(importOffProduct(product({ nutriScoreGrade: "b" }), "f1")).food;
    expect(food.nutriScore?.readFrom.per100).toEqual(food.per100);
    expect(value(importOffProduct(product({ basis: "ml", nutriScoreGrade: "b" }), "f1")).food.nutriScore?.readFrom.basis).toBe("ml");
  });

  it.each([[undefined], [null], [""], ["unknown"], ["UNKNOWN"], ["not-applicable"], ["Not-Applicable"]] as const)("%j means no letter and nothing to report", (raw) => {
    const r = letterOf(raw);
    expect(r.input.nutriScore).toBeUndefined();
    expect(r.ignored).toEqual([]);
  });

  it.each([["f"], ["z"], ["ab"], ["1"], ["a-plus"], ["null"], ["undefined"], ["c x"]] as const)("a made-up value %j means no letter and is reported", (raw) => {
    const r = letterOf(raw);
    expect(r.input.nutriScore).toBeUndefined();
    expect(r.ignored).toEqual(["nutri-score"]);
  });

  it("the imported food has the letter, and an unknown one has none (never «C»)", () => {
    expect(value(importOffProduct(product({ nutriScoreGrade: "d" }), "f1")).food.nutriScore?.grade).toBe("d");
    expect(value(importOffProduct(product({ nutriScoreGrade: "unknown" }), "f1")).food.nutriScore).toBeNull();
    expect(value(importOffProduct(product(), "f1")).food.nutriScore).toBeNull();
  });

  it("property: any text gives either a letter a to e or nothing, and only a to e in any case are letters", () => {
    fc.assert(fc.property(fc.string({ maxLength: 20 }), (raw) => {
      const r = letterOf(raw);
      const wanted = /^[a-e]$/.test(raw.trim().toLowerCase()) ? raw.trim().toLowerCase() : undefined;
      expect(r.input.nutriScore?.grade).toBe(wanted);
    }), { numRuns: 300 });
  });
});

describe("photo from Open Food Facts", () => {
  const BASE = "https://images.openfoodfacts.org/images/products/800/000/000/0019";
  const small = `${BASE}/front_it.4.200.jpg`;
  const front = `${BASE}/front_it.4.400.jpg`;
  const any = `${BASE}/1.400.jpg`;
  const imported = (images: OffImages | null | undefined) => value(offToFoodInput(product(images === undefined ? {} : { images }), "f1"));

  it("prefers the small front picture and keeps the normal one next to it", () => {
    const r = imported({ frontSmall: small, front, image: any });
    expect(r.input.photo).toEqual({ source: "open-food-facts", url: small, largeUrl: front });
    expect(r.ignored).toEqual([]);
    const food = value(importOffProduct(product({ images: { frontSmall: small, front, image: any } }), "f1")).food;
    expect(food.photo).toMatchObject({ source: "open-food-facts", url: small, largeUrl: front, attribution: expect.stringContaining("Open Food Facts") });
  });

  it("falls back to the normal front picture and then to the generic one, with no larger one", () => {
    expect(imported({ frontSmall: null, front, image: any }).input.photo).toEqual({ source: "open-food-facts", url: front, largeUrl: null });
    expect(imported({ frontSmall: null, front: null, image: any }).input.photo).toEqual({ source: "open-food-facts", url: any, largeUrl: null });
    expect(imported({ frontSmall: small, front: null, image: null }).input.photo).toEqual({ source: "open-food-facts", url: small, largeUrl: null });
  });

  it("uses the generic picture as the larger one only when there is no front picture and it differs", () => {
    expect(imported({ frontSmall: small, front: null, image: any }).input.photo).toEqual({ source: "open-food-facts", url: small, largeUrl: any });
    expect(imported({ frontSmall: small, front: null, image: small }).input.photo).toEqual({ source: "open-food-facts", url: small, largeUrl: null });
  });

  it("skips an address that is not valid and takes the next one, reporting nothing when one is usable", () => {
    const r = imported({ frontSmall: "http://images.openfoodfacts.org/a.jpg", front, image: null });
    expect(r.input.photo).toEqual({ source: "open-food-facts", url: front, largeUrl: null });
    expect(r.ignored).toEqual([]);
    // a bad larger address is left out, the usable small one stays
    expect(imported({ frontSmall: small, front: "javascript:alert(1)", image: null }).input.photo).toEqual({ source: "open-food-facts", url: small, largeUrl: null });
  });

  it.each([
    ["http", "http://images.openfoodfacts.org/a.jpg"],
    ["a foreign host", "https://example.com/a.jpg"],
    ["javascript:", "javascript:alert(1)"],
    ["data:", "data:image/png;base64,AAAA"],
    ["a too long address", `https://images.openfoodfacts.org/${"a".repeat(400)}`],
  ])("no valid address (%s): no photo, and the import says it left one out", (_label, bad) => {
    const r = imported({ frontSmall: bad, front: bad, image: bad });
    expect(r.input.photo).toBeUndefined();
    expect(r.ignored).toEqual(["photo"]);
    expect(value(importOffProduct(product({ images: { frontSmall: bad, front: null, image: null } }), "f1")).food.photo).toBeNull();
  });

  it.each([[undefined], [null], [{ frontSmall: null, front: null, image: null }], [{ frontSmall: "", front: "", image: "" }]] as const)("no picture sent (%j): no photo and nothing to report", (images) => {
    const r = imported(images as OffImages | null | undefined);
    expect(r.input.photo).toBeUndefined();
    expect(r.ignored).toEqual([]);
  });

  it("a product with both extras bad reports both, and the food is still imported", () => {
    const r = value(importOffProduct(product({ nutriScoreGrade: "zzz", images: { frontSmall: "ftp://x/a.jpg", front: null, image: null } }), "f1"));
    expect(r.ignored).toEqual(["nutri-score", "photo"]);
    expect(r.food.nutriScore).toBeNull();
    expect(r.food.photo).toBeNull();
    expect(r.food.name).toBe("Pasta test");
  });
});
