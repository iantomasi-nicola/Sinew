import { LEGACY_TARGET_COLLECTIONS, planLegacyImport } from "@sinew/data";
import { describe, expect, it } from "vitest";
import { syntheticBackup } from "../../test-support/legacy-backup";
import { IMPORT_MESSAGES, labelOf } from "./messages";
import { AREAS, REASON_CODES, slug } from "./report";

describe("import messages", () => {
  it("has the same keys in Italian and English, with the same {placeholders}", () => {
    const it_ = IMPORT_MESSAGES.it as Record<string, string>;
    const en = IMPORT_MESSAGES.en as Record<string, string>;
    expect(Object.keys(en).sort()).toEqual(Object.keys(it_).sort());
    const holes = (s: string): string[] => (s.match(/\{[a-z]+\}/g) ?? []).sort();
    for (const key of Object.keys(it_)) expect(holes(en[key] ?? ""), key).toEqual(holes(it_[key] ?? ""));
  });

  it("labels every collection, area and reason code the importer can give, in both languages", () => {
    for (const locale of ["it", "en"] as const) {
      const t = (key: string): string => (IMPORT_MESSAGES[locale] as Record<string, string>)[key] ?? "";
      for (const c of LEGACY_TARGET_COLLECTIONS) expect(labelOf(t, "col", c), c).not.toBe(c);
      for (const a of AREAS) expect(labelOf(t, "area", a), a).not.toBe(a);
      for (const r of REASON_CODES) {
        expect(labelOf(t, "reason", r), r).not.toBe(r);
        expect(labelOf(t, "action", r), r).not.toBe(r);
      }
    }
  });

  it("labels every parity check the importer computes", () => {
    const planned = planLegacyImport(syntheticBackup());
    if (!planned.ok) throw new Error("readable");
    const t = (key: string): string => (IMPORT_MESSAGES.it as Record<string, string>)[key] ?? "";
    for (const p of planned.value.parity) expect(labelOf(t, "parity", slug(p.name)), p.name).not.toBe(slug(p.name));
  });
});
