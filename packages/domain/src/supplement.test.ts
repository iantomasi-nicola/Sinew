import { describe, expect, it } from "vitest";
import { isIsoDate } from "./calendar";
import { createSupplement, createSupplementIntake, isSupplementTime, SUPPLEMENT_MEAL_TOKENS, type SupplementInput } from "./supplement";

const day = "2026-10-01";
if (!isIsoDate(day)) throw new Error("fixture day");
const base: SupplementInput = { id: "s1", name: " Creatine ", dose: " 5 g ", times: ["21:00", "~l+", "08:00", "08:00"] };

describe("isSupplementTime", () => {
  it("accepts clock times and the meal tokens, nothing else", () => {
    for (const ok of ["00:00", "08:05", "23:59", ...SUPPLEMENT_MEAL_TOKENS]) expect(isSupplementTime(ok)).toBe(true);
    for (const bad of ["24:00", "8:00", "08:60", "~x", "~bed+", "late", "", 800, null, undefined]) expect(isSupplementTime(bad)).toBe(false);
  });
});

describe("createSupplement", () => {
  it("trims, sorts and de-duplicates the times, defaults to every day and active", () => {
    const made = createSupplement(base);
    expect(made).toEqual({ ok: true, value: { id: "s1", name: "Creatine", dose: "5 g", times: ["08:00", "21:00", "~l+"], days: [], withFood: false, active: true } });
  });

  it("keeps days, stock, since, withFood and a pause; an empty dose is no dose; stock 0 is kept (null is not 0)", () => {
    const made = createSupplement({ ...base, dose: "  ", days: [4, 0, 0, 2], stock: 0, since: day, withFood: true, active: false });
    expect(made.ok && made.value).toMatchObject({ days: [0, 2, 4], stock: 0, since: day, withFood: true, active: false });
    expect(made.ok && "dose" in made.value).toBe(false);
  });

  it("refuses bad fields with a precise code", () => {
    expect(createSupplement({ ...base, id: " " })).toEqual({ ok: false, error: "invalid-id" });
    expect(createSupplement({ ...base, name: "" })).toEqual({ ok: false, error: "invalid-name" });
    expect(createSupplement({ ...base, name: "x".repeat(81) })).toEqual({ ok: false, error: "invalid-name" });
    expect(createSupplement({ ...base, dose: "x".repeat(61) })).toEqual({ ok: false, error: "invalid-dose" });
    expect(createSupplement({ ...base, times: [] })).toEqual({ ok: false, error: "invalid-times" });
    expect(createSupplement({ ...base, times: ["25:00"] })).toEqual({ ok: false, error: "invalid-times" });
    expect(createSupplement({ ...base, times: Array.from({ length: 9 }, (_, i) => `0${i}:00`) })).toEqual({ ok: false, error: "invalid-times" });
    expect(createSupplement({ ...base, days: [7] })).toEqual({ ok: false, error: "invalid-days" });
    expect(createSupplement({ ...base, days: [1.5] })).toEqual({ ok: false, error: "invalid-days" });
    expect(createSupplement({ ...base, stock: -1 })).toEqual({ ok: false, error: "invalid-stock" });
    expect(createSupplement({ ...base, stock: Number.NaN })).toEqual({ ok: false, error: "invalid-stock" });
    expect(createSupplement({ ...base, since: "2026-02-30" as never })).toEqual({ ok: false, error: "invalid-since" });
  });
});

describe("createSupplementIntake", () => {
  const intake = { id: "i1", supplementId: "s1", day, slot: "~l+", takenAt: "13:42" };

  it("accepts a tick with its moment, or `late`", () => {
    expect(createSupplementIntake(intake)).toEqual({ ok: true, value: intake });
    expect(createSupplementIntake({ ...intake, takenAt: "late" }).ok).toBe(true);
  });

  it("refuses bad fields with a precise code", () => {
    expect(createSupplementIntake({ ...intake, id: "" })).toEqual({ ok: false, error: "invalid-id" });
    expect(createSupplementIntake({ ...intake, supplementId: "" })).toEqual({ ok: false, error: "invalid-supplement" });
    expect(createSupplementIntake({ ...intake, day: "2026-13-01" as never })).toEqual({ ok: false, error: "invalid-day" });
    expect(createSupplementIntake({ ...intake, slot: "noon" })).toEqual({ ok: false, error: "invalid-slot" });
    expect(createSupplementIntake({ ...intake, takenAt: "25:00" })).toEqual({ ok: false, error: "invalid-taken" });
  });
});
