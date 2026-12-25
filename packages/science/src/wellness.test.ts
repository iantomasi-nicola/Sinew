import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { meanRmssd, shortNights } from "./index";

const ON = { enabled: true };

describe("SCI-WE-01 nights under seven hours", () => {
  it("counts by hand: 6:59 is short, 7:00 is not, and only recorded nights are in the denominator", () => {
    expect(shortNights([419, 420, 300, 480, 510], ON)).toMatchObject({ status: "ok", value: { short: 2, recorded: 5, provenance: "derived", method: { id: "SCI-WE-01", version: 1 } } });
  });
  it("agrees with a second path: sort the nights and find where 7 h falls", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 1440 }), { minLength: 1, maxLength: 90 }), (nights) => {
        const sorted = [...nights].sort((a, b) => a - b);
        const firstLong = sorted.findIndex((m) => m / 60 >= 7);
        const r = shortNights(nights, ON);
        expect(r.status === "ok" && r.value.short).toBe(firstLong === -1 ? nights.length : firstLong);
      }),
    );
  });
  it("gives no number without nights, with a zero night, or switched off", () => {
    expect(shortNights([], ON).status).toBe("invalid");
    expect(shortNights([0, 400], ON).status).toBe("invalid");
    expect(shortNights([Number.NaN], ON).status).toBe("invalid");
    expect(shortNights([400], { enabled: false })).toMatchObject({ status: "invalid", issues: [{ code: "method_disabled" }] });
  });
});

describe("SCI-WE-02 mean of ln rMSSD", () => {
  it("matches the registry vector: 40, 50, 80 ms → cube root of 160000 = 54.288 ms", () => {
    const r = meanRmssd([40, 50, 80], 7, ON);
    expect(r).toMatchObject({ status: "ok", value: { unit: "ms", provenance: "derived", method: { id: "SCI-WE-02", version: 1 } } });
    expect(r.status === "ok" ? r.value.value : null).toBeCloseTo(54.2884, 4);
  });
  it("agrees with a second path, the n-th root of the product", () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 5, max: 250, noNaN: true }), { minLength: 3, maxLength: 7 }), (v) => {
        const r = meanRmssd(v, 7, ON);
        const root = v.reduce((p, x) => p * x, 1) ** (1 / v.length);
        expect(r.status === "ok" ? r.value.value : Number.NaN).toBeCloseTo(root, 6);
      }),
    );
  });
  it("needs three recordings in every seven days, and is off when switched off", () => {
    expect(meanRmssd([40, 50], 7, ON)).toMatchObject({ status: "invalid", issues: [{ code: "insufficient_quality" }] });
    expect(meanRmssd(Array.from({ length: 11 }, () => 50), 28, ON).status).toBe("invalid");
    expect(meanRmssd(Array.from({ length: 12 }, () => 50), 28, ON).status).toBe("ok");
    expect(meanRmssd([40, 0, 50], 7, ON).status).toBe("invalid");
    expect(meanRmssd([40, 50, 60], 7, { enabled: false }).status).toBe("invalid");
  });
});
