import { describe, expect, it } from "vitest";
import { canonicalJson, compareHlc, formatHlc, hlcWall } from "./index";
import { validateRecord } from "./record";
import { stamp, uuid } from "./test-support/fixtures";

/** The rules of `push_records` (supabase/migrations): a record the server would refuse must not be valid here. */
const rec = (over: object) => ({ collection: "foods", id: uuid(1), data: { a: 1 }, hlc: stamp(1), deleted: false, ...over });

describe("local validation matches what the server accepts", () => {
  it("a live record needs data that is not null; a tombstone carries none", () => {
    expect(validateRecord(rec({})).ok).toBe(true);
    expect(validateRecord(rec({ data: null })).ok).toBe(false);
    expect(validateRecord(rec({ deleted: true, data: null })).ok).toBe(true);
    expect(validateRecord(rec({ deleted: true, data: { a: 1 } })).ok).toBe(false);
  });

  it("a stamp node id has 1 to 64 characters", () => {
    expect(validateRecord(rec({ hlc: stamp(1, 0, "n".repeat(64)) })).ok).toBe(true);
    expect(validateRecord(rec({ hlc: stamp(1, 0, "n".repeat(65)) })).ok).toBe(false);
    expect(validateRecord(rec({ hlc: "000000000000001:000000:" })).ok).toBe(false);
  });

  it("the collection name rule is the strict one (lowercase, digits and underscore, 1 to 64, starting with a letter)", () => {
    expect(validateRecord(rec({ collection: "plan_items" })).ok).toBe(true);
    for (const bad of ["", "Foods", "1foods", "foo-bar", "a".repeat(65), "foo bar"]) expect(validateRecord(rec({ collection: bad })).ok).toBe(false);
  });
});

describe("helpers shared with the sync client", () => {
  it("formatHlc and hlcWall round-trip and keep the text order equal to the logical order", () => {
    const a = formatHlc({ wall: 1_700_000_000_000, counter: 3, node: "phone" });
    expect(a).toBe(stamp(1_700_000_000_000, 3, "phone"));
    expect(hlcWall(a)).toBe(1_700_000_000_000);
    expect(compareHlc(formatHlc({ wall: 5, counter: 1, node: "a" }), formatHlc({ wall: 5, counter: 2, node: "a" }))).toBe(-1);
    expect(() => formatHlc({ wall: -1, counter: 0, node: "a" })).toThrow(RangeError);
    expect(() => formatHlc({ wall: 1, counter: 0, node: "A" })).toThrow(RangeError);
  });

  it("canonicalJson does not depend on the order of keys", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, 1], c: null } })).toBe(canonicalJson({ a: { c: null, d: [2, 1] }, b: 1 }));
    expect(canonicalJson({ a: 1 })).not.toBe(canonicalJson({ a: 2 }));
  });
});
