import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canonicalJson, toJson, type Json } from "./json";

/** A second, recursive way to the canonical text: the reference the iterative one must match. */
function recursiveCanonical(value: Json): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${(value as readonly Json[]).map(recursiveCanonical).join(",")}]`;
  const object = value as { readonly [key: string]: Json };
  return `{${Object.keys(object)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${recursiveCanonical(object[key] as Json)}`)
    .join(",")}}`;
}

describe("canonicalJson", () => {
  it("matches the recursive definition and reads back to the same value", () => {
    fc.assert(
      fc.property(fc.jsonValue(), (value) => {
        const text = canonicalJson(value as Json);
        expect(text).toBe(recursiveCanonical(value as Json));
        expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(value)));
      }),
      { numRuns: 300 },
    );
  });

  it("writes a value nested 5000 levels deep without exhausting the stack (audit A1)", () => {
    let value: Json = 1;
    for (let i = 0; i < 5000; i++) value = { a: value };
    expect(canonicalJson(value)).toBe(`${'{"a":'.repeat(5000)}1${"}".repeat(5000)}`);
  });
});

describe("toJson", () => {
  it("keeps a value too deep for JSON.stringify as its canonical text", () => {
    let value: unknown = [];
    for (let i = 0; i < 5000; i++) value = [value];
    expect(toJson(value)).toBe(`${"[".repeat(5001)}${"]".repeat(5001)}`);
  });
});
