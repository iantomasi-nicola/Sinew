import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = dirname(fileURLToPath(import.meta.url));
const TOKENS = readFileSync(resolve(SRC, "../../tokens/tokens.css"), "utf8");

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? cssFiles(path) : entry.name.endsWith(".css") ? [path] : [];
  });
}

/** Every stylesheet of the package, with comments removed so that prose cannot trigger a rule. */
const FILES = cssFiles(SRC).map((path) => ({ path: path.slice(SRC.length + 1), css: readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "") }));

/** Custom properties that a component receives from its caller (set as a CSS variable), not design tokens. */
/** Set at run time by the app (the swipe, the keyboard watch), not by a token. */
const COMPONENT_INPUTS = new Set(["--ring-size", "--swatch", "--swipe-x", "--swipe-progress", "--visual-viewport-top", "--visual-viewport-height"]);

const COLOUR_PROPERTIES = /^(color|background|background-color|fill|stroke|outline|outline-color|border|border-color|caret-color|accent-color)$/;
const TOKEN_OR_KEYWORD = /^(none|transparent|currentcolor|inherit|0|var\(--color-[a-z-]+\)|var\(--swatch\)|(\d|\.)[\d.a-z]*\s+solid\s+var\(--color-[a-z-]+\))$/i;

describe("stylesheets use design tokens only", () => {
  it("finds the stylesheets of the package, charts included", () => {
    const names = FILES.map((f) => f.path);
    expect(names).toContain("components/QuantityField.module.css");
    expect(names).toContain("components/ProposalReview.module.css");
    expect(names).toContain("components/charts/Chart.module.css");
    expect(names).toContain("components/charts/Ring.module.css");
  });

  it.each(FILES)("$path has no literal colours, pixel sizes or !important", ({ css }) => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\(/i);
    expect(css).not.toMatch(/\d\s*px\b/i);
    expect(css).not.toMatch(/!\s*important/i);
  });

  it.each(FILES)("$path gives colour properties a colour token or a keyword", ({ css }) => {
    for (const [, property, value] of css.matchAll(/^\s*([a-z-]+)\s*:\s*([^;{}]+);/gm)) {
      if (property === undefined || value === undefined || !COLOUR_PROPERTIES.test(property)) continue;
      expect(value.trim(), `${property}: ${value}`).toMatch(TOKEN_OR_KEYWORD);
    }
  });

  it.each(FILES)("$path only references custom properties that exist (or that it defines)", ({ css }) => {
    const own = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
    for (const [, name] of css.matchAll(/var\((--[a-z0-9-]+)/g)) {
      if (name === undefined || own.has(name) || COMPONENT_INPUTS.has(name)) continue;
      expect(TOKENS, name).toContain(`${name}:`);
    }
  });

  it("the field and its action share one line, centred on the input, and the input can shrink or send a long action below it", () => {
    const css = FILES.find((f) => f.path === "components/Field.module.css")?.css ?? "";
    const control = /\.control\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(control).toMatch(/display:\s*flex/);
    expect(control).toMatch(/align-items:\s*center/);
    expect(control).toMatch(/flex-wrap:\s*wrap/);
    const input = /\.control\s*>\s*\.input\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(input).toMatch(/flex:\s*1\s+1\s+10rem/);
  });

  it("a segmented row wraps instead of letting long words run into the next segment (SNW-5307)", () => {
    const css = FILES.find((f) => f.path === "components/SegmentedControl.module.css")?.css ?? "";
    expect(/\.row\s*\{([^}]*)\}/.exec(css)?.[1] ?? "").toMatch(/flex-wrap:\s*wrap/);
    expect(/\.row \.segment\s*\{([^}]*)\}/.exec(css)?.[1] ?? "").toMatch(/min-inline-size:\s*max-content/);
  });

  it("an action bar button keeps its label on one line without outgrowing the screen (a min size beats a max size: 320 px at 200% text)", () => {
    const css = FILES.find((f) => f.path === "components/ActionBar.module.css")?.css ?? "";
    const button = /\.main\s*>\s*\*\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    // min-inline-size: max-content would win over max-inline-size: 100% and push a long label past the right edge.
    expect(button).not.toMatch(/min-inline-size:\s*max-content/);
    expect(button).toMatch(/flex:\s*1\s+1\s+max-content/);
    expect(button).toMatch(/max-inline-size:\s*100%/);
  });

  it("the odd tile of a metric grid takes the row only when no wide tile before it has already taken one (bia-reference: two impedances stay side by side)", () => {
    const css = FILES.find((f) => f.path === "components/Metric.module.css")?.css ?? "";
    expect(css).not.toMatch(/\n\s*\.grid > \.metric:last-child:nth-child\(odd\)/);
    expect(css).toMatch(/\.grid:not\(:has\(> \.wide\)\) > \.metric:last-child:nth-child\(odd\)/);
    expect(css).toMatch(/\.grid > \.wide:first-child ~ \.metric:last-child:nth-child\(even\)/);
  });

  it("the quantity input does not impose its intrinsic width, so the row fits a 390 px phone", () => {
    // A text input contributes about 280 px to the minimum width of its flex row, which made the whole page scroll sideways.
    const css = FILES.find((f) => f.path === "components/QuantityField.module.css")?.css ?? "";
    const input = /\.input\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(input).toMatch(/inline-size:\s*0\b/);
    expect(input).toMatch(/min-width:\s*0\b/);
  });

  it.each(FILES)("$path takes every duration and curve from the motion tokens", ({ css }) => {
    for (const [, property, value] of css.matchAll(/^\s*(transition|animation)(?:-[a-z]+)?\s*:\s*([^;{}]+);/gm)) {
      if (property === undefined || value === undefined) continue;
      expect(value, `${property}: ${value}`).not.toMatch(/\b\d+(\.\d+)?m?s\b/);
      if (value.trim() !== "none") expect(value).toContain("var(--motion-");
    }
  });
});

describe("the voice of the system", () => {
  const rules = FILES.flatMap(({ path, css }) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector = "", body = ""]) => ({ path, selector: selector.trim(), body })));

  it("a figure and a page title are set on the width axis, not only in a bigger size", () => {
    for (const [size, stretch] of [["display", /--font-stretch-display/], ["headline", /--font-stretch-title/], ["title", /--font-stretch-/], ["figure", /--font-stretch-/]] as const) {
      const drawn = rules.filter((r) => r.body.includes(`var(--font-size-${size})`));
      expect(drawn.length, size).toBeGreaterThan(0);
      for (const r of drawn) expect(r.body, `${r.path} ${r.selector}`).toMatch(stretch);
    }
  });

  it("small capitals label figures and table heads; section titles are written like titles", () => {
    const title = rules.find((r) => r.path === "components/Section.module.css" && r.selector === ".title");
    expect(title?.body).not.toContain("uppercase");
    expect(title?.body).toContain("var(--color-on-surface)");
  });

  it.each(["Button", "Chip", "SegmentedControl", "DayStrip"])("%s gives way under the finger by the token, and moves back by the token", (name) => {
    const css = FILES.find((f) => f.path === `components/${name}.module.css`)?.css ?? "";
    expect(css).toMatch(/:active[^{]*\{[^}]*scale:\s*var\(--press-scale\)/);
    expect(css).toMatch(/transition:[^;]*scale var\(--motion-fast\)/);
  });

  it("every row of figures uses tabular digits", () => {
    for (const [path, selector] of [["Metric", ".value"], ["List", ".figure"], ["DayStrip", ".day"], ["Field", ".input"], ["charts/Ring", ".value"]] as const) {
      expect(rules.find((r) => r.path === `components/${path}.module.css` && r.selector === selector)?.body, `${path} ${selector}`).toContain("tabular-nums");
    }
  });
});

describe("Chip", () => {
  const chip = FILES.find((f) => f.path === "components/Chip.module.css")?.css ?? "";
  it("marks the selected state with a check that is not colour, and never taller than the chip's own line (SNW-6400)", () => {
    const rule = /\.selected::before\s*\{([^}]*)\}/.exec(chip)?.[1] ?? "";
    expect(rule).toContain('content: ""');
    expect(rule).toMatch(/border-width:\s*0 [\d.]+rem [\d.]+rem 0/);
    // The check sits in the chip's flex line: it cannot push the minimum height (the touch target) up.
    expect(rule).toMatch(/block-size:\s*0\.\d+rem/);
    expect(rule).not.toMatch(/margin-block-start|position:/);
  });
});
