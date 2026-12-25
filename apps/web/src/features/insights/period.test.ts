import type { IsoDate } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { MAX_CUSTOM_DAYS, parsePeriod, periodParams, periodQuery, rangeProblem, rememberPeriod, shortcutRange } from "./period";

const d = (s: string): IsoDate => s as IsoDate;
const yesterday = d("2026-12-24");
const parse = (query: string) => parsePeriod(new URLSearchParams(query), yesterday);

describe("parsePeriod", () => {
  it("uses 28 days ending yesterday without an address, and the presets that exist", () => {
    expect(parse("").choice).toEqual({ days: 28, to: "2026-12-24", from: "2026-11-27", preset: 28 });
    expect(parse("days=7").choice).toMatchObject({ days: 7, from: "2026-12-18", preset: 7 });
    expect(parse("days=84").choice.days).toBe(84);
    expect(parse("days=10")).toMatchObject({ choice: { days: 28 }, rejected: false });
  });
  it("counts both ends of two dates chosen by hand, which win over ?days=", () => {
    const { choice, rejected } = parse("days=7&from=2026-12-01&to=2026-12-14");
    expect(choice).toEqual({ days: 14, from: "2026-12-01", to: "2026-12-14", preset: null });
    expect(rejected).toBe(false);
    expect(parse("from=2026-12-24&to=2026-12-24").choice.days).toBe(1);
  });
  it("falls back to the preset and says so for dates that cannot be a period", () => {
    for (const bad of [
      "from=2026-12-14",
      "to=2026-12-14",
      "from=2026-02-30&to=2026-03-10",
      "from=ieri&to=oggi",
      "from=2026-12-14&to=2026-12-01",
      "from=2026-12-01&to=2026-12-25",
      "from=1999-12-31&to=2000-01-10",
      `from=2025-12-25&to=2026-12-24`,
    ]) {
      const { choice, rejected } = parse(`days=7&${bad}`);
      expect(rejected, bad).toBe(true);
      expect(choice.preset, bad).toBe(7);
    }
  });
  it("accepts exactly the longest period and no more", () => {
    // 52 whole weeks: 25 Dec 2025 – 24 Dec 2026 is 365 days, one day after 26 Dec 2025 is 364.
    expect(MAX_CUSTOM_DAYS).toBe(364);
    expect(parse("from=2025-12-26&to=2026-12-24").rejected).toBe(false);
    expect(parse("from=2025-12-26&to=2026-12-24").choice.days).toBe(364);
    expect(parse("from=2025-12-25&to=2026-12-24").rejected).toBe(true);
  });
});

describe("rangeProblem", () => {
  it("names why two days are not a period", () => {
    expect(rangeProblem("", "2026-12-01", yesterday)).toBe("date");
    expect(rangeProblem("2026-12-05", "2026-12-01", yesterday)).toBe("order");
    expect(rangeProblem("2026-12-01", "2026-12-25", yesterday)).toBe("future");
    expect(rangeProblem("2025-12-25", "2026-12-24", yesterday)).toBe("long");
    expect(rangeProblem("2026-01-01", "2026-12-24", yesterday)).toBeNull();
    expect(rangeProblem("2026-12-01", "2026-12-05", yesterday)).toBeNull();
  });
});

describe("periodQuery", () => {
  it("writes the address a period came from, so moving between pages keeps it", () => {
    expect(periodQuery(parse("days=84").choice)).toBe("days=84");
    expect(periodQuery(parse("from=2026-12-01&to=2026-12-14").choice)).toBe("from=2026-12-01&to=2026-12-14");
  });
});

describe("shortcutRange", () => {
  it("gives last month, the month so far and the year so far, each ending no later than yesterday", () => {
    expect(shortcutRange("lastMonth", d("2026-12-24"))).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(shortcutRange("monthToDate", d("2026-12-24"))).toEqual({ from: "2026-12-01", to: "2026-12-24" });
    // January: last month is December of the year before.
    expect(shortcutRange("lastMonth", d("2027-01-14"))).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(shortcutRange("yearToDate", d("2027-03-10"))).toEqual({ from: "2027-01-01", to: "2027-03-10" });
  });
  it("is not offered when today has no complete day of it, or when it is longer than a period can be", () => {
    // Yesterday was the last day of November: today is 1 December, so there is no month so far.
    expect(shortcutRange("monthToDate", d("2026-11-30"))).toBeNull();
    // 1 January: yesterday is in the year before.
    expect(shortcutRange("yearToDate", d("2026-12-31"))).toBeNull();
    // 1 Jan – 24 Dec is 358 days: offered now (the limit used to be 180).
    expect(shortcutRange("yearToDate", d("2026-12-24"))).toEqual({ from: "2026-01-01", to: "2026-12-24" });
    // 1 Jan – 30 Dec 2027 is 364 days (offered, on the 31st); in the leap year 2028 the same range is 365 days and is not.
    expect(shortcutRange("yearToDate", d("2027-12-30"))).toEqual({ from: "2027-01-01", to: "2027-12-30" });
    expect(shortcutRange("yearToDate", d("2028-12-30"))).toBeNull();
    expect(shortcutRange("yearToDate", d("2028-12-29"))).toEqual({ from: "2028-01-01", to: "2028-12-29" });
  });
});

describe("remembered period", () => {
  it("is used only when the address names no period, and read back through the same checks", () => {
    localStorage.clear();
    expect(periodParams(new URLSearchParams("area=body")).get("days")).toBeNull();
    rememberPeriod(parse("from=2026-12-01&to=2026-12-14").choice);
    expect(periodParams(new URLSearchParams("area=body")).get("from")).toBe("2026-12-01");
    expect(periodParams(new URLSearchParams("days=7&area=body")).get("from")).toBeNull();
    localStorage.setItem("sinew.insights.period", "from=nonsense&to=2026-12-14");
    expect(parsePeriod(periodParams(new URLSearchParams("")), yesterday).choice.days).toBe(28);
    localStorage.clear();
  });
});
