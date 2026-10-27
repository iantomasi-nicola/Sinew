import { describe, expect, it } from "vitest";
import { isLocale, LOCALES, MESSAGES, pickLocale } from "./messages";

describe("messages", () => {
  it("every locale has the same non-empty keys", () => {
    const keys = Object.keys(MESSAGES.it).sort();
    for (const locale of LOCALES) {
      expect(Object.keys(MESSAGES[locale]).sort()).toEqual(keys);
      for (const value of Object.values(MESSAGES[locale])) expect(value.trim()).not.toBe("");
    }
  });

  it("picks the first supported browser language and defaults to Italian", () => {
    expect(pickLocale(["en-GB", "it"])).toBe("en");
    expect(pickLocale(["fr-FR", "it-IT"])).toBe("it");
    expect(pickLocale(["fr", "de"])).toBe("it");
    expect(pickLocale([])).toBe("it");
  });

  it("recognises only supported locales", () => {
    expect(isLocale("en")).toBe(true);
    expect(isLocale("fr")).toBe(false);
    expect(isLocale(null)).toBe(false);
  });
});
