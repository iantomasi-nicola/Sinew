import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createFood, type Food } from "./food";
import { createQuantity, type Quantity, type Unit } from "./quantity";
import { formatQuantityText, MAX_TYPED_QUANTITY, parseQuantityText, suggestUnits } from "./quantitytext";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${JSON.stringify(r.error)}`);
  return r.value;
}
const qty = (amount: number, unit: Unit): Quantity => value(createQuantity(amount, unit));
const parsed = (text: string, ctx = {}): [number, Unit] => {
  const q = value(parseQuantityText(text, ctx));
  return [q.amount, q.unit];
};
const code = (text: string, ctx = {}): string => {
  const r = parseQuantityText(text, ctx);
  return r.ok ? "ok" : r.error.code;
};
const food = (extra: object = {}): Food =>
  value(createFood({ id: "f", name: "F", basis: "g", per100: { kcal: 100 }, source: "user", ...extra }));

describe("parseQuantityText: numbers and units", () => {
  it.each([
    ["150 g", [150, "g"]],
    ["150g", [150, "g"]],
    ["1,5 kg", [1.5, "kg"]],
    ["1.5 kg", [1.5, "kg"]],
    ["0,25 l", [0.25, "l"]],
    ["250 ML", [250, "ml"]],
    ["33 cl", [330, "ml"]],
    ["2 dl", [200, "ml"]],
    ["2 litri", [2, "l"]],
    ["100 grammi", [100, "g"]],
    ["100 gr.", [100, "g"]],
    ["3 pz", [3, "piece"]],
    ["3 pezzi", [3, "piece"]],
    ["2 pcs", [2, "piece"]],
    ["2 packs", [2, "pack"]],
    ["1 confezione", [1, "pack"]],
    ["0 g", [0, "g"]],
    ["  200   g  ", [200, "g"]],
    [",5 l", [0.5, "l"]],
  ] as const)("%s", (text, expected) => {
    expect(parsed(text)).toEqual(expected);
  });
});

describe("parseQuantityText: fractions and words", () => {
  it.each([
    ["½ conf", [0.5, "pack"]],
    ["1/2 conf", [0.5, "pack"]],
    ["1 1/2 l", [1.5, "l"]],
    ["1½ kg", [1.5, "kg"]],
    ["2¾ l", [2.75, "l"]],
    ["¼ pack", [0.25, "pack"]],
    ["3/2 kg", [1.5, "kg"]],
    ["mezzo litro", [0.5, "l"]],
    ["mezza confezione", [0.5, "pack"]],
    ["un pezzo", [1, "piece"]],
    ["una conf", [1, "pack"]],
    ["half kg", [0.5, "kg"]],
  ] as const)("%s", (text, expected) => {
    expect(parsed(text)).toEqual(expected);
  });

  it("rejects bad fractions", () => {
    expect(code("1/0 g")).toBe("invalid-number");
    expect(code("1 3/2 g")).toBe("invalid-number");
  });
});

describe("parseQuantityText: multiplication", () => {
  it.each([
    ["2 x 125 g", [250, "g"]],
    ["3x100g", [300, "g"]],
    ["2 × 1/2 l", [1, "l"]],
    ["4 * 33 cl", [1320, "ml"]],
    ["6 X 1,5 l", [9, "l"]],
  ] as const)("%s", (text, expected) => {
    expect(parsed(text)).toEqual(expected);
  });

  it("applies the default unit to the factor term", () => {
    expect(parsed("3 x 2", { defaultUnit: "piece" })).toEqual([6, "piece"]);
    expect(code("3 x 2")).toBe("unit-required");
  });

  it.each(["0 x 100 g", "2 x 3 x 4 g", "100 g x 3", "1,5 x 100 g", "2 x"])("rejects %s", (text) => {
    expect(code(text)).not.toBe("ok");
  });
});

describe("parseQuantityText: ambiguity is never guessed", () => {
  it("a bare number needs the caller's default unit", () => {
    expect(code("2")).toBe("unit-required");
    expect(code("½")).toBe("unit-required");
    expect(code("una")).toBe("unit-required");
    expect(parsed("2", { defaultUnit: "g" })).toEqual([2, "g"]);
    expect(parsed("½", { defaultUnit: "pack" })).toEqual([0.5, "pack"]);
  });

  it("a unit in the text wins over the default", () => {
    expect(parsed("2 kg", { defaultUnit: "g" })).toEqual([2, "kg"]);
  });

  it("empty text is an error, never 0", () => {
    expect(code("")).toBe("empty");
    expect(code("   ")).toBe("empty");
    expect(code("", { defaultUnit: "g" })).toBe("empty");
  });

  it.each([
    ["1.500 g", "ambiguous-number"],
    ["2,250 kg", "ambiguous-number"],
    ["1.000.000 g", "ambiguous-number"],
    ["1,5,3 g", "invalid-number"],
    ["-5 g", "negative-amount"],
    ["100-200 g", "range-not-allowed"],
    ["1 – 2 pz", "range-not-allowed"],
    ["1 a 2 pz", "range-not-allowed"],
    ["da 1 a 2 pz", "range-not-allowed"],
    ["100 g - 200 g", "range-not-allowed"],
    ["g", "invalid-number"],
    ["abc", "invalid-number"],
    ["1 cucchiaio", "unsupported-unit"],
    ["2 tbsp", "unsupported-unit"],
    ["1 etto", "unsupported-unit"],
    ["3 foo", "unknown-unit"],
    ["1 g g", "unknown-unit"],
    ["x".repeat(101), "too-long"],
  ])("%s -> %s", (text, expected) => {
    expect(code(text)).toBe(expected);
  });

  it("0.125 is a decimal, not a thousands separator", () => {
    expect(parsed("0,125 kg")).toEqual([0.125, "kg"]);
  });
});

describe("parseQuantityText with a food", () => {
  it("accepts units the food can convert and refuses the others", () => {
    const egg = food({ pieceSize: qty(60, "g") });
    expect(code("2 pz", { food: egg })).toBe("ok");
    expect(code("100 g", { food: egg })).toBe("ok");
    expect(code("1 conf", { food: egg })).toBe("not-convertible");
    expect(code("100 ml", { food: egg })).toBe("not-convertible");
  });
});

describe("suggestUnits", () => {
  it("lists what makes sense, most natural first", () => {
    expect(suggestUnits(food())).toEqual(["g", "kg"]);
    expect(suggestUnits(food({ basis: "ml" }))).toEqual(["ml", "l"]);
    expect(suggestUnits(food({ pieceSize: qty(60, "g") }))).toEqual(["piece", "g", "kg"]);
    expect(suggestUnits(food({ pieceSize: qty(60, "g"), packSize: qty(360, "g") }))).toEqual(["pack", "piece", "g", "kg"]);
  });
});

describe("formatQuantityText", () => {
  it("writes with the chosen separator", () => {
    expect(value(formatQuantityText(qty(1.5, "kg")))).toBe("1,5 kg");
    expect(value(formatQuantityText(qty(1.5, "kg"), "."))).toBe("1.5 kg");
    expect(value(formatQuantityText(qty(2, "pack")))).toBe("2 conf");
  });

  it("refuses an amount it cannot write plainly", () => {
    expect(formatQuantityText(qty(1e-9, "g"))).toEqual({ ok: false, error: "unrepresentable" });
  });
});

describe("properties", () => {
  it("never throws on arbitrary text", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 150 }), fc.option(fc.constantFrom<Unit>("g", "kg", "ml", "l", "piece", "pack"), { nil: undefined }), (text, defaultUnit) => {
        const r = parseQuantityText(text, defaultUnit === undefined ? {} : { defaultUnit });
        if (r.ok) expect(Number.isFinite(r.value.amount) && r.value.amount >= 0).toBe(true);
        else expect(r.error.message).not.toContain("\n");
      }),
      { numRuns: 500 },
    );
    fc.assert(fc.property(fc.stringMatching(/^[0-9 ,./x½¼¾a-z-]{0,40}$/), (text) => { parseQuantityText(text); }), { numRuns: 1000 });
  });

  it("format then parse returns the same quantity", () => {
    const unit = fc.constantFrom<Unit>("g", "kg", "ml", "l", "piece", "pack");
    // Up to the typed-quantity limit in every unit (1000 is the largest unit scale: kg and l). Three decimals included
    // (audit B2): the formatter disambiguates them, the property no longer leaves them out.
    const amount = fc.double({ min: 0, max: MAX_TYPED_QUANTITY / 1000, noNaN: true }).filter((x) => /^\d+(\.\d+)?$/.test(String(x)));
    const threeDecimals = fc.integer({ min: 1000, max: 999_999 }).map((n) => n / 1000);
    fc.assert(
      fc.property(fc.oneof(amount, threeDecimals), unit, fc.constantFrom<"," | ".">(",", "."), (a, u, sep) => {
        const q = qty(a, u);
        const text = value(formatQuantityText(q, sep));
        expect(value(parseQuantityText(text))).toEqual(q);
      }),
      { numRuns: 1000 },
    );
  });
});

describe("format writes what parse reads back (audit B2)", () => {
  it("three decimals get a fourth zero, so they never read as a thousands separator", () => {
    expect(formatQuantityText(qty(1.125, "kg"))).toEqual({ ok: true, value: "1,1250 kg" });
    expect(formatQuantityText(qty(2.375, "l"), ".")).toEqual({ ok: true, value: "2.3750 l" });
    expect(value(parseQuantityText("1,1250 kg"))).toEqual(qty(1.125, "kg"));
    // Below 1 there is no ambiguity, and other lengths are left as they are.
    expect(formatQuantityText(qty(0.125, "kg"))).toEqual({ ok: true, value: "0,125 kg" });
    expect(formatQuantityText(qty(1.25, "kg"))).toEqual({ ok: true, value: "1,25 kg" });
  });
});

describe("an upper limit on typed quantities (audit B6)", () => {
  it("refuses an amount above the limit in the unit's base, in one line", () => {
    const huge = parseQuantityText("999999999999999999999999 g");
    expect(huge.ok).toBe(false);
    expect(!huge.ok && huge.error.code).toBe("out-of-range");
    expect(!huge.ok && huge.error.message).not.toContain("\n");
    expect(parseQuantityText(`${MAX_TYPED_QUANTITY + 1} g`).ok).toBe(false);
    expect(parseQuantityText("1001 kg").ok).toBe(false);
    expect(parseQuantityText("3 x 400 kg").ok).toBe(false);
  });

  it("accepts the limit itself: 1000 kg, 1000 l, a million pieces", () => {
    expect(value(parseQuantityText("1000 kg"))).toEqual(qty(1000, "kg"));
    expect(value(parseQuantityText("1000 l"))).toEqual(qty(1000, "l"));
    expect(value(parseQuantityText(`${MAX_TYPED_QUANTITY} pz`))).toEqual(qty(MAX_TYPED_QUANTITY, "piece"));
  });
});
