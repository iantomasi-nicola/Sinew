import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { OFF_PHOTO_ATTRIBUTION, amountInBasis, conversionFor, createFood, isOffImageUrl, isPhotoPath, nutriScoreIsStale, nutrientsOf, type Food, type FoodInput, type FoodPhotoInput } from "./food";
import { createQuantity, type Quantity, type Unit } from "./quantity";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const qty = (amount: number, unit: Unit): Quantity => value(createQuantity(amount, unit));

const rice: FoodInput = { id: "rice", name: "  Rice  ", basis: "g", per100: { kcal: 350, protein: 7, carbs: 78, fat: 1 }, source: "label" };
const egg = (): Food => value(createFood({ id: "egg", name: "Egg", basis: "g", per100: { kcal: 143, protein: 12.6, carbs: 0.7, fat: 9.5 }, source: "open-food-facts", pieceSize: qty(60, "g") }));

describe("createFood", () => {
  it("trims the name, keeps unknown nutrients as null and confirms a non-generated source by default", () => {
    const f = value(createFood(rice));
    expect(f.name).toBe("Rice");
    expect(f.per100.salt).toBeNull();
    expect(f.per100.fibre).toBeNull();
    expect(f.confirmed).toBe(true);
    expect(f.brand).toBeNull();
  });

  it("a generated estimate starts unconfirmed", () => {
    expect(value(createFood({ ...rice, source: "ai-estimate" })).confirmed).toBe(false);
  });

  it.each([
    ["empty id", { id: " " }, "invalid-id"],
    ["empty name", { name: "   " }, "invalid-name"],
    ["unknown source", { source: "magic" as never }, "invalid-source"],
    ["unknown basis", { basis: "kg" as never }, "invalid-basis"],
    ["negative nutrient", { per100: { kcal: 100, protein: -1 } }, "invalid-nutrient"],
    ["non-finite nutrient", { per100: { kcal: Infinity } }, "invalid-nutrient"],
    ["energy above 900 kcal per 100 g", { per100: { kcal: 901 } }, "invalid-nutrient"],
    ["macros above 100 g per 100 g", { per100: { kcal: 400, protein: 60, carbs: 40, fat: 5 } }, "macros-exceed-100"],
    ["barcode with 9 digits", { barcode: "123456789" }, "invalid-barcode"],
    ["piece in millilitres for a food counted in grams", { pieceSize: qty(60, "ml") }, "invalid-size"],
    ["zero-size pack", { packSize: qty(0, "g") }, "invalid-size"],
  ] as const)("rejects %s", (_label, patch, error) => {
    expect(createFood({ ...rice, ...patch } as FoodInput)).toEqual({ ok: false, error });
  });

  it("accepts the edges: 900 kcal, macros up to 100.5 for label rounding, a 13-digit barcode", () => {
    expect(createFood({ ...rice, per100: { kcal: 900, fat: 100 }, barcode: "5449000000996" }).ok).toBe(true);
    expect(createFood({ ...rice, per100: { kcal: 400, protein: 50.5, carbs: 50 } }).ok).toBe(true);
  });
});

describe("nutrients of a quantity, by hand", () => {
  it("250 g of rice: 875 kcal, 17.5 g protein, 195 g carbs, 2.5 g fat; salt stays unknown", () => {
    const n = value(nutrientsOf(value(createFood(rice)), qty(250, "g")));
    expect(n.kcal).toBeCloseTo(875, 9);
    expect(n.protein).toBeCloseTo(17.5, 9);
    expect(n.carbs).toBeCloseTo(195, 9);
    expect(n.fat).toBeCloseTo(2.5, 9);
    expect(n.salt).toBeNull();
  });

  it("kilograms are converted: 0.25 kg gives the same as 250 g", () => {
    const f = value(createFood(rice));
    expect(value(nutrientsOf(f, qty(0.25, "kg"))).kcal).toBeCloseTo(875, 9);
  });

  it("2 eggs of 60 g are 120 g: 171.6 kcal and 15.12 g protein", () => {
    const n = value(nutrientsOf(egg(), qty(2, "piece")));
    expect(n.kcal).toBeCloseTo(171.6, 9);
    expect(n.protein).toBeCloseTo(15.12, 9);
  });

  it("a pack uses the declared pack size: one 125 g pack at 60 kcal per 100 g is 75 kcal", () => {
    const yogurt = value(createFood({ id: "y", name: "Yogurt", basis: "g", per100: { kcal: 60 }, source: "label", packSize: qty(125, "g") }));
    expect(value(nutrientsOf(yogurt, qty(1, "pack"))).kcal).toBeCloseTo(75, 9);
    expect(value(nutrientsOf(yogurt, qty(0.5, "pack"))).kcal).toBeCloseTo(37.5, 9);
  });

  it("a food counted in millilitres: 1 l of milk at 46 kcal per 100 ml is 460 kcal; a mass is refused", () => {
    const milk = value(createFood({ id: "m", name: "Milk", basis: "ml", per100: { kcal: 46 }, source: "label" }));
    expect(value(nutrientsOf(milk, qty(1, "l"))).kcal).toBeCloseTo(460, 9);
    expect(nutrientsOf(milk, qty(100, "g"))).toEqual({ ok: false, error: "conversion-required" });
  });

  it("pieces without a declared size are refused, never guessed", () => {
    expect(nutrientsOf(value(createFood(rice)), qty(2, "piece"))).toEqual({ ok: false, error: "conversion-required" });
    expect(amountInBasis(value(createFood(rice)), qty(1, "pack"))).toEqual({ ok: false, error: "conversion-required" });
  });

  it("exposes the declared conversion for pieces and packs, and none otherwise", () => {
    expect(conversionFor(egg(), "piece")).toBeDefined();
    expect(conversionFor(egg(), "pack")).toBeUndefined();
    expect(conversionFor(egg(), "g")).toBeUndefined();
  });
});

describe("aisle", () => {
  const base = { id: "f1", name: "Chicken breast", basis: "g" as const, per100: { kcal: 110, protein: 23 }, source: "user" as const };
  it("is null by default, set by the user when given alone, and keeps who set it", () => {
    expect(value(createFood(base))).toMatchObject({ aisle: null, aisleBy: null });
    expect(value(createFood({ ...base, aisle: "meat" }))).toMatchObject({ aisle: "meat", aisleBy: "user" });
    expect(value(createFood({ ...base, aisle: "meat", aisleBy: "ai" }))).toMatchObject({ aisle: "meat", aisleBy: "ai" });
  });
  it("refuses an unknown aisle and a setter without an aisle", () => {
    expect(createFood({ ...base, aisle: "garage" as never })).toEqual({ ok: false, error: "invalid-aisle" });
    expect(createFood({ ...base, aisleBy: "ai" })).toEqual({ ok: false, error: "invalid-aisle" });
    expect(createFood({ ...base, aisle: "meat", aisleBy: "robot" as never })).toEqual({ ok: false, error: "invalid-aisle" });
  });
});

describe("description", () => {
  const base = { id: "f1", name: "Homemade pancakes", basis: "g" as const, per100: { kcal: 220 }, source: "user" as const };
  it("is optional, trimmed, null when blank, and limited in length", () => {
    expect(value(createFood(base)).description).toBeNull();
    expect(value(createFood({ ...base, description: "  2 eggs, skimmed milk, 100 g flour per 4 pancakes  " })).description).toBe("2 eggs, skimmed milk, 100 g flour per 4 pancakes");
    expect(value(createFood({ ...base, description: "   " })).description).toBeNull();
    expect(createFood({ ...base, description: "x".repeat(501) })).toEqual({ ok: false, error: "invalid-description" });
    expect(value(createFood({ ...base, description: "x".repeat(500) })).description).toHaveLength(500);
  });
});

describe("nutri-score", () => {
  const base = { id: "f1", name: "Biscuits", basis: "g" as const, per100: { kcal: 450, protein: 6, carbs: 70, fat: 16, sugars: 25 }, source: "user" as const };
  const fromOff = (over: Record<string, unknown> = {}) => ({ grade: "c" as const, source: "open-food-facts" as const, readFrom: { basis: "g" as const, per100: base.per100 }, ...over });

  it("is absent by default: unknown is not a letter", () => {
    expect(value(createFood(base)).nutriScore).toBeNull();
    expect(value(createFood({ ...base, nutriScore: null })).nutriScore).toBeNull();
  });

  it.each(["a", "b", "c", "d", "e"] as const)("accepts the letter %s from Open Food Facts and keeps what it was read with", (grade) => {
    const f = value(createFood({ ...base, nutriScore: fromOff({ grade }) }));
    expect(f.nutriScore?.grade).toBe(grade);
    expect(f.nutriScore?.source).toBe("open-food-facts");
    expect(f.nutriScore?.readFrom.basis).toBe("g");
    expect(f.nutriScore?.readFrom.per100.kcal).toBe(450);
    expect(f.nutriScore?.readFrom.per100.salt).toBeNull();
  });

  it("a letter typed by the person refers to the values the food has now", () => {
    const f = value(createFood({ ...base, nutriScore: { grade: "d", source: "user" } }));
    expect(f.nutriScore).toMatchObject({ grade: "d", source: "user", readFrom: { basis: "g", per100: { kcal: 450, fat: 16 } } });
  });

  it.each([
    ["an upper-case letter", { grade: "C" }],
    ["a sixth letter", { grade: "f" }],
    ["a word", { grade: "unknown" }],
    ["an empty grade", { grade: "" }],
    ["a number", { grade: 3 }],
    ["an AI estimate as the source", { source: "ai-estimate" }],
    ["a missing source", { source: undefined }],
    ["an Open Food Facts letter without the values it was read with", { readFrom: undefined }],
    ["a fingerprint with a negative value", { readFrom: { basis: "g", per100: { kcal: -1 } } }],
    ["a fingerprint with a text value", { readFrom: { basis: "g", per100: { kcal: "450" } } }],
    ["a fingerprint with a non-finite value", { readFrom: { basis: "g", per100: { kcal: Infinity } } }],
    ["a fingerprint with a wrong basis", { readFrom: { basis: "kg", per100: {} } }],
    ["a fingerprint that is not an object", { readFrom: "450" }],
  ])("rejects %s", (_label, patch) => {
    expect(createFood({ ...base, nutriScore: fromOff(patch) } as FoodInput)).toEqual({ ok: false, error: "invalid-nutri-score" });
  });

  it("is stale only when the values it was read with have changed", () => {
    const f = value(createFood({ ...base, nutriScore: fromOff() }));
    expect(nutriScoreIsStale(f)).toBe(false);
    // an edit that carries the letter over unchanged but changes the sugars
    const edited = value(createFood({ ...base, per100: { ...base.per100, sugars: 5 }, nutriScore: f.nutriScore }));
    expect(edited.nutriScore).toEqual(f.nutriScore);
    expect(nutriScoreIsStale(edited)).toBe(true);
    // a value that was unknown and is now stated, and a value that is now unknown again
    expect(nutriScoreIsStale(value(createFood({ ...base, per100: { ...base.per100, salt: 0 }, nutriScore: f.nutriScore })))).toBe(true);
    expect(nutriScoreIsStale(value(createFood({ ...base, per100: { kcal: 450, protein: 6, carbs: 70, fat: 16 }, nutriScore: f.nutriScore })))).toBe(true);
    // the same values in another order of keys are the same values
    expect(nutriScoreIsStale(value(createFood({ ...base, per100: { sugars: 25, fat: 16, carbs: 70, protein: 6, kcal: 450 }, nutriScore: f.nutriScore })))).toBe(false);
    // per 100 ml is not per 100 g
    expect(nutriScoreIsStale(value(createFood({ ...base, basis: "ml", nutriScore: f.nutriScore })))).toBe(true);
  });

  it("null is not zero: a value that was unknown and is now 0 makes the letter stale", () => {
    const withZero = value(createFood({ ...base, per100: { ...base.per100, fibre: 0 }, nutriScore: fromOff({ readFrom: { basis: "g", per100: { ...base.per100, fibre: null } } }) }));
    expect(nutriScoreIsStale(withZero)).toBe(true);
  });

  it("a food without a letter is never stale; a letter typed by the person goes stale as well after an edit", () => {
    expect(nutriScoreIsStale(value(createFood(base)))).toBe(false);
    const typed = value(createFood({ ...base, nutriScore: { grade: "b", source: "user" } }));
    const edited = value(createFood({ ...base, per100: { ...base.per100, fat: 3 }, nutriScore: typed.nutriScore }));
    expect(nutriScoreIsStale(typed)).toBe(false);
    expect(nutriScoreIsStale(edited)).toBe(true);
  });

  it("property: a letter carried over is stale exactly when some nutrient differs", () => {
    const amount = fc.option(fc.integer({ min: 0, max: 20 }), { nil: null });
    const triple = fc.tuple(amount, amount, amount);
    fc.assert(fc.property(triple, triple, (a, b) => {
      const per = (t: readonly [number | null, number | null, number | null]) => ({ kcal: t[0], protein: t[1], salt: t[2] });
      const first = value(createFood({ ...base, per100: per(a), nutriScore: { grade: "a", source: "user" } }));
      const second = value(createFood({ ...base, per100: per(b), nutriScore: first.nutriScore }));
      expect(nutriScoreIsStale(second)).toBe(a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2]);
    }), { numRuns: 200 });
  });
});

describe("photo of the product", () => {
  const base = { id: "f1", name: "Biscuits", basis: "g" as const, per100: { kcal: 450 }, source: "open-food-facts" as const };
  const SMALL = "https://images.openfoodfacts.org/images/products/800/000/000/0019/front_it.4.200.jpg";
  const BIG = "https://images.openfoodfacts.org/images/products/800/000/000/0019/front_it.4.400.jpg";
  const own = { source: "own" as const, path: "9f1c2d3e-0000-4000-8000-000000000001/f1.webp", bytes: 20_480, updatedAt: 1_793_000_000_000 };

  it("is absent by default", () => {
    expect(value(createFood(base)).photo).toBeNull();
  });

  it("an Open Food Facts picture gets the attribution from the domain, not from the caller", () => {
    const f = value(createFood({ ...base, photo: { source: "open-food-facts", url: SMALL, largeUrl: BIG } }));
    expect(f.photo).toEqual({ source: "open-food-facts", url: SMALL, largeUrl: BIG, attribution: "Foto: Open Food Facts contributors, CC BY-SA 3.0" });
    expect(f.photo).toMatchObject({ attribution: OFF_PHOTO_ATTRIBUTION });
    // Checked at the source on 26/12/2026 (world.openfoodfacts.org/terms-of-use links creativecommons.org/licenses/by-sa/3.0): version 3.0.
    expect(OFF_PHOTO_ATTRIBUTION).toBe("Foto: Open Food Facts contributors, CC BY-SA 3.0");
    expect(value(createFood({ ...base, photo: { source: "open-food-facts", url: SMALL } })).photo).toMatchObject({ largeUrl: null });
    // the static host is Open Food Facts too, and the host is case-insensitive
    expect(createFood({ ...base, photo: { source: "open-food-facts", url: "https://static.openfoodfacts.org/images/misc/x.png" } }).ok).toBe(true);
    expect(createFood({ ...base, photo: { source: "open-food-facts", url: "https://Images.OpenFoodFacts.org/images/a.jpg" } }).ok).toBe(true);
  });

  it("a photo of a food carried over to an edit is accepted as it is", () => {
    const f = value(createFood({ ...base, photo: { source: "open-food-facts", url: SMALL, largeUrl: BIG } }));
    expect(value(createFood({ ...base, name: "Biscuits 2", photo: f.photo })).photo).toEqual(f.photo);
    const g = value(createFood({ ...base, photo: own }));
    expect(value(createFood({ ...base, photo: g.photo })).photo).toEqual(g.photo);
  });

  it.each([
    ["http", "http://images.openfoodfacts.org/images/a.jpg"],
    ["another host", "https://example.com/images/a.jpg"],
    ["a look-alike host", "https://images.openfoodfacts.org.example.com/a.jpg"],
    ["credentials that hide the real host", "https://images.openfoodfacts.org@example.com/a.jpg"],
    ["a user-info trick", "https://images.openfoodfacts.org:pw@example.com/a.jpg"],
    ["a port", "https://images.openfoodfacts.org:8443/a.jpg"],
    ["a sub-domain", "https://evil.images.openfoodfacts.org/a.jpg"],
    ["the world host (not a picture host)", "https://world.openfoodfacts.org/a.jpg"],
    ["javascript:", "javascript:alert(1)"],
    ["data:", "data:image/png;base64,AAAA"],
    ["a protocol-relative address", "//images.openfoodfacts.org/a.jpg"],
    ["a backslash", "https://images.openfoodfacts.org\\@example.com/a.jpg"],
    ["a space", "https://images.openfoodfacts.org/a b.jpg"],
    ["a line break", "https://images.openfoodfacts.org/a.jpg\n"],
    ["a leading space", " https://images.openfoodfacts.org/a.jpg"],
    ["an empty text", ""],
    ["a too long address", `https://images.openfoodfacts.org/${"a".repeat(300)}.jpg`],
  ])("rejects an Open Food Facts picture with %s", (_label, url) => {
    expect(createFood({ ...base, photo: { source: "open-food-facts", url } })).toEqual({ ok: false, error: "invalid-photo" });
    expect(createFood({ ...base, photo: { source: "open-food-facts", url: SMALL, largeUrl: url } })).toEqual({ ok: false, error: "invalid-photo" });
  });

  it("accepts the longest address", () => {
    const url = `https://images.openfoodfacts.org/${"a".repeat(300 - "https://images.openfoodfacts.org/".length)}`;
    expect(url).toHaveLength(300);
    expect(createFood({ ...base, photo: { source: "open-food-facts", url } }).ok).toBe(true);
  });

  it("an own photo is a path, a size and a date", () => {
    expect(value(createFood({ ...base, photo: own })).photo).toEqual(own);
    expect(createFood({ ...base, photo: { ...own, bytes: 262_144 } }).ok).toBe(true);
    expect(createFood({ ...base, photo: { ...own, bytes: 1, updatedAt: 0 } }).ok).toBe(true);
  });

  it.each([
    ["a parent segment", { path: "u/../other/f1.webp" }],
    ["a leading parent segment", { path: "../f1.webp" }],
    ["a current-directory segment", { path: "u/./f1.webp" }],
    ["a leading slash", { path: "/u/f1.webp" }],
    ["a trailing slash", { path: "u/f1.webp/" }],
    ["an empty segment", { path: "u//f1.webp" }],
    ["a backslash", { path: "u\\f1.webp" }],
    ["a scheme", { path: "https://example.com/f1.webp" }],
    ["a space", { path: "u/f 1.webp" }],
    ["an empty path", { path: "" }],
    ["a path of 201 characters", { path: "a".repeat(201) }],
    ["zero bytes", { bytes: 0 }],
    ["negative bytes", { bytes: -5 }],
    ["fractional bytes", { bytes: 100.5 }],
    ["262145 bytes", { bytes: 262_145 }],
    ["NaN bytes", { bytes: Number.NaN }],
    ["a negative date", { updatedAt: -1 }],
    ["a fractional date", { updatedAt: 1.5 }],
    ["a date as text", { updatedAt: "2026-11-04" }],
  ])("rejects an own photo with %s", (_label, patch) => {
    expect(createFood({ ...base, photo: { ...own, ...patch } as FoodPhotoInput })).toEqual({ ok: false, error: "invalid-photo" });
  });

  it("accepts a path of 200 characters", () => {
    expect(createFood({ ...base, photo: { ...own, path: "a".repeat(200) } }).ok).toBe(true);
  });

  it("rejects an unknown source and a value that is not an object", () => {
    expect(createFood({ ...base, photo: { source: "camera", url: SMALL } as never })).toEqual({ ok: false, error: "invalid-photo" });
    expect(createFood({ ...base, photo: "https://images.openfoodfacts.org/a.jpg" as never })).toEqual({ ok: false, error: "invalid-photo" });
  });

  it("property: only https on an Open Food Facts picture host is an address; any other web address is refused", () => {
    fc.assert(fc.property(fc.webUrl({ validSchemes: ["http", "https", "ftp"] }), (url) => {
      expect(isOffImageUrl(url)).toBe(false);
    }), { numRuns: 200 });
    fc.assert(fc.property(fc.constantFrom("images", "static"), fc.stringMatching(/^[a-z0-9/._-]{0,60}$/), (host, path) => {
      expect(isOffImageUrl(`https://${host}.openfoodfacts.org/${path}`)).toBe(true);
      expect(isOffImageUrl(`https://${host}.openfoodfacts.org.${path}x/`)).toBe(false);
      expect(isOffImageUrl(`http://${host}.openfoodfacts.org/${path}`)).toBe(false);
    }), { numRuns: 200 });
  });

  it("property: a path of safe segments is a path unless a segment is . or ..", () => {
    const segment = fc.stringMatching(/^[A-Za-z0-9._-]{1,12}$/);
    fc.assert(fc.property(fc.array(segment, { minLength: 1, maxLength: 6 }), (segments) => {
      expect(isPhotoPath(segments.join("/"))).toBe(!segments.some((s) => s === "." || s === ".."));
    }), { numRuns: 300 });
  });
});
