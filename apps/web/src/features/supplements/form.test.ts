import { createSupplement, isIsoDate } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { buildSupplement, EMPTY_VALUES, toggled, valuesFor } from "./form";

describe("buildSupplement", () => {
  it("builds from what was typed: trimmed name, a dose of free text, times, days, whole stock", () => {
    const made = buildSupplement({ ...EMPTY_VALUES, name: " Creatina ", dose: "5 g", times: ["~l+", "08:00"], days: [4, 0], stock: " 30 ", withFood: true }, "s1");
    expect(made).toEqual({ ok: true, value: { id: "s1", name: "Creatina", dose: "5 g", times: ["08:00", "~l+"], days: [0, 4], stock: 30, withFood: true, active: true } });
  });

  it("an empty stock is not counted (not 0), and a typed 0 is kept", () => {
    const none = buildSupplement({ ...EMPTY_VALUES, name: "A", times: ["08:00"] }, "s1");
    expect(none.ok && "stock" in none.value).toBe(false);
    const zero = buildSupplement({ ...EMPTY_VALUES, name: "A", times: ["08:00"], stock: "0" }, "s1");
    expect(zero.ok && zero.value.stock).toBe(0);
  });

  it("names the first thing wrong", () => {
    const ok = { ...EMPTY_VALUES, name: "A", times: ["08:00"] };
    expect(buildSupplement({ ...ok, name: "  " }, "s1")).toEqual({ ok: false, error: "invalid-name" });
    expect(buildSupplement({ ...ok, times: [] }, "s1")).toEqual({ ok: false, error: "invalid-times" });
    expect(buildSupplement({ ...ok, stock: "-3" }, "s1")).toEqual({ ok: false, error: "invalid-stock" });
    expect(buildSupplement({ ...ok, stock: "2,5" }, "s1")).toEqual({ ok: false, error: "invalid-stock" });
    expect(buildSupplement({ ...ok, dose: "x".repeat(61) }, "s1")).toEqual({ ok: false, error: "invalid-dose" });
  });

  it("keeps a start day and a pause", () => {
    const since = "2026-11-20";
    if (!isIsoDate(since)) throw new Error("fixture");
    const made = buildSupplement({ ...EMPTY_VALUES, name: "A", times: ["08:00"], since, active: false }, "s1");
    expect(made.ok && made.value).toMatchObject({ since, active: false });
  });
});

describe("valuesFor", () => {
  it("round-trips a supplement through the form", () => {
    const made = createSupplement({ id: "s1", name: "Omega 3", dose: "2 capsule", times: ["~d+"], days: [1, 3], stock: 12, withFood: true, active: false });
    if (!made.ok) throw new Error(made.error);
    const values = valuesFor(made.value);
    expect(values).toMatchObject({ name: "Omega 3", dose: "2 capsule", stock: "12", withFood: true, active: false, since: null });
    expect(buildSupplement(values, "s1")).toEqual(made);
  });
});

describe("toggled", () => {
  it("adds what is missing and removes what is there, keeping the order", () => {
    expect(toggled(["a", "b"], "c")).toEqual(["a", "b", "c"]);
    expect(toggled(["a", "b", "c"], "b")).toEqual(["a", "c"]);
  });
});
