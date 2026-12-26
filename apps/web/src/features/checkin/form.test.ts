import type { IsoDate } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { validate, valuesFor } from "./form";

const TODAY = "2026-12-26" as IsoDate;

describe("the body fat field", () => {
  const check = (bodyFat: string): ReturnType<typeof validate> => validate({ ...valuesFor(TODAY, [], "it").values, weight: "75", bodyFat }, TODAY);

  it("refuses 0 %: a body has some fat, so a zero is a missing reading and would meet any goal (SNW-7600)", () => {
    expect(check("0")).toEqual({ ok: false, errors: { bodyFat: "errBodyFat" } });
    expect(check("0,0")).toEqual({ ok: false, errors: { bodyFat: "errBodyFat" } });
    expect(check("101")).toEqual({ ok: false, errors: { bodyFat: "errBodyFat" } });
  });

  it("takes a percentage, or nothing at all", () => {
    expect(check("20,5")).toMatchObject({ ok: true, value: { bodyFatPercent: 20.5 } });
    expect(check("")).toMatchObject({ ok: true });
  });
});
