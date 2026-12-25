import { describe, expect, it } from "vitest";
import { formatTestTime, parseTestKm, parseTestTime } from "./model";

describe("what is typed for a running test", () => {
  it("a time is mm:ss or h:mm:ss; empty is not typed; the rest is refused", () => {
    expect([parseTestTime("21:30"), parseTestTime("1:05:00"), parseTestTime(" 9:05 ")]).toEqual([1290, 3900, 545]);
    expect(parseTestTime("  ")).toBeUndefined();
    expect([parseTestTime("0:00"), parseTestTime("21:75"), parseTestTime("abc"), parseTestTime("21")]).toEqual([null, null, null, null]);
  });
  it("a distance is kilometres with a comma or a dot", () => {
    expect([parseTestKm("5"), parseTestKm("7,4"), parseTestKm("7.425")]).toEqual([5000, 7400, 7425]);
    expect(parseTestKm("")).toBeUndefined();
    expect([parseTestKm("0"), parseTestKm("-3"), parseTestKm("1e3"), parseTestKm("1,2345")]).toEqual([null, null, null, null]);
  });
  it("shows a time back as it was typed", () => {
    expect([formatTestTime(1290), formatTestTime(3900), formatTestTime(545)]).toEqual(["21:30", "1:05:00", "9:05"]);
  });
});
