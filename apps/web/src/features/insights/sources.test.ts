import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SHORT_SLEEP_MINUTES } from "@sinew/science";
import { describe, expect, it } from "vitest";
import { INSIGHTS_MESSAGES } from "./messages";
import { SOURCES } from "./sources";

const registry = readFileSync(resolve(process.cwd(), "../../docs/SCIENTIFIC_METHODS.md"), "utf8");

describe("the sources on screen follow the scientific registry", () => {
  it("every PMID and DOI is registered, and the threshold is the registry's", () => {
    for (const s of SOURCES) {
      expect(registry, s.pmid).toContain(`PMID ${s.pmid}`);
      expect(registry, s.doi).toContain(s.doi);
    }
    expect(registry).toContain(`< ${SHORT_SLEEP_MINUTES} min`);
  });
  it("no text of the screen promises a score or a diagnosis", () => {
    const words = Object.values(INSIGHTS_MESSAGES).flatMap((c) => Object.values(c)).join("\n");
    expect(words).not.toMatch(/readiness|prontezza|recovery score|battery|batteria|level \d|livello \d/i);
  });
});
