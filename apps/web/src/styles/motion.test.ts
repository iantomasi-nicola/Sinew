import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/*
  Motion is a token, never a literal: every animation and transition takes its duration from `--motion-*` and its easing from
  `--easing-*`, so the single reduced-motion switch in packages/tokens reaches all of them. An animation that never ends is
  allowed only where it says «working» (the allowlist below) and must stop under `prefers-reduced-motion`.
*/
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" || entry.name === "dist" ? [] : cssFiles(path);
    return entry.name.endsWith(".module.css") ? [path] : [];
  });
}

const FILES = [...cssFiles(join(ROOT, "packages/ui/src")), ...cssFiles(join(ROOT, "apps/web/src"))].map((path) => ({
  path: path.slice(ROOT.length + 1),
  css: readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
}));

/** Indicators of work in progress that may repeat for ever. Each must have a reduced-motion override. */
const ENDLESS_ALLOWED = new Set([
  "packages/ui/src/components/Button.module.css",
  "packages/ui/src/components/Skeleton.module.css",
  "apps/web/src/pwa/UpdateButton.module.css",
  "apps/web/src/features/scale/Scale.module.css",
  "apps/web/src/features/foods/capture/Capture.module.css",
]);

const DURATION = /(?:^|\s)(\d*\.?\d+m?s)(?=\s|$)/;
const MOTION_PROPERTY = /(?<![-\w])(animation|transition)\s*:\s*([^;{}]+);/g;

describe("motion comes from tokens", () => {
  it("finds the stylesheets with motion", () => {
    expect(FILES.filter((f) => /(animation|transition)\s*:/.test(f.css)).length).toBeGreaterThan(15);
  });

  it.each(FILES.filter((f) => /(animation|transition)\s*:/.test(f.css)))("$path: no literal duration or easing", ({ css }) => {
    for (const [, , value] of css.matchAll(MOTION_PROPERTY)) {
      const v = (value ?? "").trim();
      if (v === "none") continue;
      // An animation driven by the scroll position (`animation-timeline`) has no duration in time: it follows the finger, not the clock.
      if (/animation-timeline\s*:/.test(css) && /^[\w-]+ linear both$/.test(v)) continue;
      expect(v, `literal duration in «${v}»`).not.toMatch(DURATION);
      expect(v, `literal easing in «${v}»`).not.toMatch(/cubic-bezier|steps\(|\bease(-in|-out|-in-out)?\b/);
      expect(v, `no duration token in «${v}»`).toMatch(/var\(--motion-/);
    }
  });

  it("an animation that never ends is a listed work indicator with a reduced-motion override", () => {
    const endless = FILES.filter((f) => /animation\s*:[^;]*\binfinite\b/.test(f.css));
    expect(endless.length).toBeGreaterThan(0);
    for (const file of endless) {
      expect(ENDLESS_ALLOWED.has(file.path), `${file.path} repeats for ever without being allowed`).toBe(true);
      expect(file.css, `${file.path} keeps animating under reduced motion`).toMatch(/prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*animation:\s*none/);
    }
  });

  it("the token file collapses every duration under reduced motion", () => {
    const tokens = readFileSync(join(ROOT, "packages/tokens/tokens.css"), "utf8");
    const reduce = /prefers-reduced-motion: reduce\)\s*\{\s*:root\s*\{([^}]*)\}/.exec(tokens)?.[1] ?? "";
    for (const name of ["fast", "base", "slow"]) expect(reduce).toContain(`--motion-${name}: 0ms`);
  });
});
