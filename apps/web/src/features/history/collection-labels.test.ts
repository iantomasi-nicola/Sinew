import { APP_COLLECTION_SCHEMAS } from "@sinew/data/app-schemas";
import { describe, expect, it } from "vitest";
import { IMPORT_MESSAGES } from "../import/messages";

describe("history: a readable name for every collection (SNW-3903)", () => {
  it.each(["it", "en"] as const)("every collection of the app has a label in %s, so the history never shows a code", (locale) => {
    const labels = IMPORT_MESSAGES[locale] as Readonly<Record<string, string>>;
    const missing = Object.keys(APP_COLLECTION_SCHEMAS).filter((c) => labels[`col.${c}`] === undefined);
    expect(missing).toEqual([]);
  });
});
