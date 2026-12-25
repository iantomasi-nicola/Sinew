import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { INDICATOR_TONE } from "../data/indicator";
import { LOCALES } from "./messages";
import { DATA_MESSAGES, failureKey } from "./data-messages";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.|test-support|data-messages\.ts$/.test(path) ? [path] : [];
  });
}

describe("data screens messages", () => {
  it("both languages have the same non-empty keys", () => {
    const keys = Object.keys(DATA_MESSAGES.it).sort();
    for (const locale of LOCALES) {
      expect(Object.keys(DATA_MESSAGES[locale]).sort()).toEqual(keys);
      for (const value of Object.values(DATA_MESSAGES[locale])) expect(value.trim()).not.toBe("");
    }
  });

  it("every key is used by a screen: no text is left over", () => {
    const used = sources(SRC).map((path) => readFileSync(path, "utf8")).join("\n");
    const mapper = readFileSync(join(SRC, "i18n/data-messages.ts"), "utf8").split("export function failureKey")[1] ?? "";
    // Built from a variable: the indicator kinds and the backup file failure codes.
    const dynamic = new Set([
      ...Object.keys(INDICATOR_TONE).map((kind) => `sync.${kind}`),
      ...["malformed-json", "unsupported-version", "invalid-structure", "checksum-mismatch"].map((code) => `restore.code.${code}`),
    ]);
    const unused = Object.keys(DATA_MESSAGES.it).filter((key) => !dynamic.has(key) && !used.includes(`"${key}"`) && !mapper.includes(`"${key}"`));
    expect(unused).toEqual([]);
  });

  it("every failure code gets words, and an unknown one gets the generic sentence", () => {
    for (const code of ["network", "unauthorized", "server", "malformed-response", "rejected-request", "quota-exceeded", "no-progress", "unsendable", "disposed", "invalid-credentials", "rate-limited", "unconfigured", "cloud-incomplete", "not-confirmed", "restore-point-missing", "wrong-phase"]) {
      expect(failureKey(code)).not.toBe("err.unknown");
    }
    expect(failureKey("something-new")).toBe("err.unknown");
  });
});
