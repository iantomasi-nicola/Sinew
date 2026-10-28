import { describe, expect, it } from "vitest";
import { MAX_RECORD_DATA_DEPTH, MAX_RECORD_DATA_LENGTH, validateRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";

const input = (data: unknown) => ({ collection: "weights", id: "00000000-0000-4000-8000-000000000001", data, hlc: "000000000000001:000000:aaaa", deleted: false });

describe("validateRecord", () => {
  it("keeps a data key named __proto__ (the validator must not drop it)", () => {
    const data: unknown = JSON.parse('{"__proto__":"x","nested":{"__proto__":1}}');
    const result = validateRecord(input(data));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const stored = result.value.data as Record<string, unknown>;
    expect(Object.keys(stored)).toEqual(["__proto__", "nested"]);
    expect(Object.keys(stored["nested"] as object)).toEqual(["__proto__"]);
  });
});

/** JSON nested `levels` deep: `{a:{a:…1}}`. Built iteratively, so building it cannot overflow. */
const nested = (levels: number): unknown => {
  let value: unknown = 1;
  for (let i = 0; i < levels; i++) value = { a: value };
  return value;
};

describe("validateRecord limits (audit A1)", () => {
  it("refuses data nested 5000 levels deep with an error, never a RangeError", () => {
    const result = validateRecord(input(nested(5000)));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(/nested deeper than 64/);
  });

  it("accepts data exactly at the depth limit and refuses one level more", () => {
    // The record's data object is level 1: `nested(n)` has n objects around the leaf.
    expect(validateRecord(input(nested(MAX_RECORD_DATA_DEPTH))).ok).toBe(true);
    expect(validateRecord(input(nested(MAX_RECORD_DATA_DEPTH + 1))).ok).toBe(false);
    expect(validateRecord(input([[[]]])).ok).toBe(true);
  });

  it("refuses data whose JSON text is longer than the size limit, and accepts the limit itself", () => {
    // `{"s":"…"}` is 8 characters around the string.
    const atLimit = { s: "x".repeat(MAX_RECORD_DATA_LENGTH - 8) };
    expect(JSON.stringify(atLimit)).toHaveLength(MAX_RECORD_DATA_LENGTH);
    expect(validateRecord(input(atLimit)).ok).toBe(true);
    const over = validateRecord(input({ s: "x".repeat(MAX_RECORD_DATA_LENGTH - 7) }));
    expect(over.ok).toBe(false);
    expect(!over.ok && over.error).toMatch(/longer than 1048576/);
  });

  it("stops early on shared sub-trees that would expand exponentially", () => {
    let shared: unknown = "x".repeat(1000);
    for (let i = 0; i < 60; i++) shared = [shared, shared];
    expect(validateRecord(input(shared)).ok).toBe(false);
  });
});

describe("the record key and data.id agree (audit M4)", () => {
  const key = "aaaaaaaa-0000-4000-8000-000000000001";
  const other = "bbbbbbbb-0000-4000-8000-000000000002";
  const food = (id: string) => ({ id, name: "Rice", basis: "g", per100: { kcal: 350 }, source: "user" });
  const row = (data: unknown, deleted = false) => ({ collection: "foods", id: key, data, hlc: "001800000000000:000000:dev-b", deleted });

  it("refuses a record whose data.id is another id, with a one-line reason", () => {
    const result = validateRecord(row(food(other)), ALL_DOMAIN_COLLECTION_SCHEMAS);
    expect(result).toEqual({ ok: false, error: `data.id: "${other}" differs from the record id "${key}"` });
    // Without a collection schema the data is not an entity of the domain: its id may name something else.
    expect(validateRecord(row(food(other))).ok).toBe(true);
  });

  it("accepts data.id equal to the key, data without an id, and a tombstone", () => {
    expect(validateRecord(row(food(key)), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(row({ kg: 70 })).ok).toBe(true);
    expect(validateRecord(row(null, true)).ok).toBe(true);
  });
});
