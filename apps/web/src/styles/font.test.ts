import { readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/*
  The font files hold only the part of the design space the tokens use (tools/fonts/limit-axes.py). A token outside it would be
  drawn at the nearest edge without a word, and a file with the whole space back in would cost the first visit 26 KB.
*/
const HERE = dirname(fileURLToPath(import.meta.url));
const base = readFileSync(join(HERE, "base.css"), "utf8");
const tokens = readFileSync(resolve(HERE, "../../../../packages/tokens/tokens.css"), "utf8");
const values = (name: string): number[] => [...tokens.matchAll(new RegExp(`--font-${name}-[a-z]+:\\s*(\\d+)`, "g"))].map((m) => Number(m[1]));
const ranges = (property: string): string[] => [...base.matchAll(new RegExp(`\\s${property}: (\\d+)%? (\\d+)%?;`, "g"))].map((m) => `${m[1] ?? ""}-${m[2] ?? ""}`);

describe("the self-hosted font", () => {
  it("covers every weight and width of the tokens", () => {
    expect(ranges("font-weight")).toEqual(["400-600", "400-600"]);
    expect(ranges("font-stretch")).toEqual(["100-151", "100-151"]);
    expect(values("weight").length).toBeGreaterThan(3);
    for (const weight of values("weight")) expect(weight >= 400 && weight <= 600, String(weight)).toBe(true);
    for (const width of values("stretch")) expect(width >= 100 && width <= 151, String(width)).toBe(true);
  });

  it("stays light: Latin under 36 KB, the extended letters under 25 KB", () => {
    expect(statSync(join(HERE, "fonts/roboto-flex-latin.woff2")).size).toBeLessThan(36 * 1024);
    expect(statSync(join(HERE, "fonts/roboto-flex-latin-ext.woff2")).size).toBeLessThan(25 * 1024);
  });
});
