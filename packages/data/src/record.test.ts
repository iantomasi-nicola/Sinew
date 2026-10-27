import { describe, expect, it } from "vitest";
import { validateRecord } from "./record";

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
