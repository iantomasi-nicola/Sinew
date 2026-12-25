import { describe, expect, it } from "vitest";
import { changedFields, recordLabel } from "./recorddiff";

describe("changedFields", () => {
  it("lists the top-level fields that differ, added and removed ones included, ignoring key order", () => {
    expect(changedFields({ kg: 70, note: "a", extra: 1 }, { note: "a", kg: 71, tag: [1, { x: 2 }] })).toEqual(["extra", "kg", "tag"]);
  });
  it("compares nested values structurally and null apart from a missing field", () => {
    expect(changedFields({ items: [{ g: 1 }] }, { items: [{ g: 1 }] })).toEqual([]);
    expect(changedFields({ items: [{ g: 1 }] }, { items: [{ g: 2 }] })).toEqual(["items"]);
    expect(changedFields({ a: null }, {})).toEqual(["a"]);
  });
  it("data that is not an object differs as a whole", () => {
    expect(changedFields(3, 3)).toEqual([]);
    expect(changedFields(3, 4)).toEqual(["(value)"]);
    expect(changedFields(null, { a: 1 })).toEqual(["(value)"]);
  });
});

describe("recordLabel", () => {
  it("takes the first well-known text field, trimmed and cut", () => {
    expect(recordLabel({ note: "x", name: "  Oats\nrolled " })).toBe("Oats rolled");
    expect(recordLabel({ title: "t".repeat(100) })?.length).toBe(60);
  });
  it("is null when nothing readable is there", () => {
    expect(recordLabel({ name: "  ", kg: 70 })).toBeNull();
    expect(recordLabel([1])).toBeNull();
    expect(recordLabel(null)).toBeNull();
  });
});
