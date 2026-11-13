import { describe, expect, it } from "vitest";
import { dateTimeFormat, numberFormat, pluralRules } from "./intl";

describe("shared Intl formatters", () => {
  it("builds one formatter per locale and options and reuses it", () => {
    expect(numberFormat("it", { maximumFractionDigits: 1 })).toBe(numberFormat("it", { maximumFractionDigits: 1 }));
    expect(dateTimeFormat("en", { weekday: "long", timeZone: "UTC" })).toBe(dateTimeFormat("en", { weekday: "long", timeZone: "UTC" }));
    expect(pluralRules("en")).toBe(pluralRules("en"));
  });

  it("keeps different locales and different options apart", () => {
    expect(numberFormat("it")).not.toBe(numberFormat("en"));
    expect(numberFormat("it", { maximumFractionDigits: 1 })).not.toBe(numberFormat("it", { maximumFractionDigits: 2 }));
    expect(numberFormat("it")).not.toBe(numberFormat("it", {}));
  });

  it("formats like a fresh formatter", () => {
    expect(numberFormat("it", { maximumFractionDigits: 1 }).format(1234.56)).toBe(new Intl.NumberFormat("it", { maximumFractionDigits: 1 }).format(1234.56));
    const day = new Date("2026-11-02T00:00:00Z");
    expect(dateTimeFormat("en", { weekday: "long", timeZone: "UTC" }).format(day)).toBe("Monday");
    expect(dateTimeFormat("it", { weekday: "long", timeZone: "UTC" }).format(day)).toBe("lunedì");
  });
});
