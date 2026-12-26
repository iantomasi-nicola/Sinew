import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/*
  The width axis is the voice of the system (docs/DESIGN_DIRECTION.md): a rule of a screen that takes the size of a title or of a figure
  also says its width, or one heading in ten would look like another typeface. A unit or the label of a big button says `text`.
  The components of packages/ui have the same check in their own suite.
*/
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FILES = readdirSync(ROOT, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".module.css"));

describe("text colours", () => {
  it("the outline tone draws lines and small glyphs, never words: on a control it falls under 4.5:1", () => {
    const words = FILES.flatMap((path) => {
      const css = readFileSync(join(ROOT, path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body = ""]) => /(?<!-)color:\s*var\(--color-outline\)/.test(body) && /font-size/.test(body)).map(([, selector = ""]) => `${path} ${selector.trim()}`);
    });
    expect(words).toEqual([]);
  });
});

describe("titles and figures are set on the width axis", () => {
  it("every rule with their size also states its width", () => {
    const sized = FILES.flatMap((path) => {
      const css = readFileSync(join(ROOT, path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body = ""]) => /(?<!-)font-size:\s*[^;]*var\(--font-size-(title|headline|figure|display)\)/.test(body)).map(([, selector = "", body = ""]) => ({ name: `${path} ${selector.trim()}`, body }));
    });
    expect(sized.length).toBeGreaterThan(15);
    expect(sized.filter((rule) => !rule.body.includes("font-stretch: var(--font-stretch-")).map((rule) => rule.name)).toEqual([]);
  });
});
