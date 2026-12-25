import { argbFromHex, Hct } from "@material/material-color-utilities";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildCss, buildPalette, NUTRI_SCORE_COLOURS, type ColorRole } from "./generate";
import { DEFAULT_PALETTE, PALETTE_IDS, PALETTES, type PaletteSpec } from "./palettes";

function luminance(hex: string): number {
  const channel = (i: number): number => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** [foreground, background, minimum ratio]: 4.5 for text, 3 for controls and borders (WCAG AA). */
const PAIRS: readonly (readonly [ColorRole, ColorRole, number])[] = [
  ["onSurface", "surface", 4.5],
  ["onSurface", "surfaceContainerHighest", 4.5],
  ["onSurfaceVariant", "surface", 4.5],
  ["onSurfaceVariant", "surfaceContainerHigh", 4.5],
  ["primary", "surface", 4.5],
  ["primary", "surfaceContainerHigh", 4.5],
  ["onPrimary", "primary", 4.5],
  ["onPrimaryContainer", "primaryContainer", 4.5],
  ["onSecondaryContainer", "secondaryContainer", 4.5],
  ["onTertiaryContainer", "tertiaryContainer", 4.5],
  ["tertiary", "surface", 4.5],
  ["error", "surface", 4.5],
  ["onError", "error", 4.5],
  ["onErrorContainer", "errorContainer", 4.5],
  ["inverseOnSurface", "inverseSurface", 4.5],
  ["outline", "surface", 3],
  ["outline", "surfaceContainerHigh", 3],
  // The page sits on the lowest surface and content panels on the low one: text must read on both.
  ["onSurfaceVariant", "surfaceContainerLowest", 4.5],
  ["onSurfaceVariant", "surfaceContainerLow", 4.5],
  ["onSurfaceVariant", "surfaceContainerHighest", 4.5],
  ["primary", "surfaceContainerLow", 4.5],
  // Every filled accent (primary, secondary, tertiary) carries its own text colour, and the accents read as text on the card surfaces (SNW-3708: vivid measured).
  ["onSecondary", "secondary", 4.5],
  ["onTertiary", "tertiary", 4.5],
  ["secondary", "surfaceContainerLow", 4.5],
  ["tertiary", "surfaceContainerLow", 4.5],
  ["primary", "surfaceContainerHighest", 4.5],
];

/** Mixes two colours in sRGB like `color-mix(in srgb, a p%, b)`. */
function mix(a: string, b: string, share: number): string {
  const channel = (hex: string, i: number): number => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const out = [0, 1, 2].map((i) => Math.round(channel(a, i) * share + channel(b, i) * (1 - share)));
  return `#${out.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/** Glass is translucent: what shows through goes from the darkest to the lightest surface, so text is checked on both. */
const GLASS: readonly (readonly [string, ColorRole, number])[] = [
  ["bar", "surfaceContainerHigh", 0.72],
  ["header", "surfaceContainerLowest", 0.78],
  ["sheet", "surfaceContainer", 0.86],
];

describe.each(PALETTE_IDS)("colour tokens: %s", (id) => {
  const spec: PaletteSpec = PALETTES[id];
  const palette = buildPalette(spec);

  it.each(PAIRS)("%s on %s reaches %s:1", (fg, bg, min) => {
    expect(contrast(palette[fg], palette[bg])).toBeGreaterThanOrEqual(min);
  });

  it.each(GLASS)("text reads on the %s glass whatever scrolls under it", (_name, base, share) => {
    for (const behind of ["surfaceContainerLowest", "surfaceContainerHighest"] as const) {
      const glass = mix(palette[base], palette[behind], share);
      expect(contrast(palette.onSurface, glass), `onSurface over ${behind}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(palette.onSurfaceVariant, glass), `onSurfaceVariant over ${behind}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(palette.primary, glass), `primary over ${behind}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  /** The tonal fills of chips and badges are translucent: the text on them is checked over the darkest and the lightest surface. */
  it("text on the tonal chips and badges reads over every surface (4.5:1)", () => {
    for (const behind of ["surfaceContainerLowest", "surface", "surfaceContainerLow", "surfaceContainerHigh", "surfaceContainerHighest"] as const) {
      // The accent fill (active chip, badge, current day) sits on pages and cards, never on the highest surface (that one is for inputs and pressed states).
      if (behind !== "surfaceContainerHighest") expect(contrast(palette.primary, mix(palette.primary, palette[behind], 0.16)), `primary on accent fill over ${behind}`).toBeGreaterThanOrEqual(4.5);
      const neutral = mix(palette.onSurface, palette[behind], 0.07);
      expect(contrast(palette.onSurfaceVariant, neutral), `onSurfaceVariant on neutral fill over ${behind}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  /** Placeholder text uses onSurfaceVariant on the field fill (surfaceContainerHigh); the focus ring is primary against the page. */
  it("placeholders and the focus ring are visible", () => {
    expect(contrast(palette.onSurfaceVariant, palette.surfaceContainerHigh)).toBeGreaterThanOrEqual(4.5);
    for (const behind of ["surfaceContainerLowest", "surface", "surfaceContainerLow", "surfaceContainerHigh"] as const) {
      expect(contrast(palette.primary, palette[behind]), `focus ring on ${behind}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("surfaces get lighter in the documented order", () => {
    const order: ColorRole[] = ["surfaceContainerLowest", "surface", "surfaceContainerLow", "surfaceContainer", "surfaceContainerHigh", "surfaceContainerHighest"];
    const lum = order.map((r) => luminance(palette[r]));
    expect([...lum].sort((a, b) => a - b)).toEqual(lum);
  });

  it("no visible colour sits in the blue hue band (200-280 degrees)", () => {
    for (const [role, hex] of Object.entries(palette)) {
      const hct = Hct.fromInt(argbFromHex(hex));
      const bluish = hct.hue >= 200 && hct.hue <= 280 && hct.chroma > 8;
      expect(bluish, `${role} ${hex} hue ${Math.round(hct.hue)} chroma ${Math.round(hct.chroma)}`).toBe(false);
    }
  });

  it("the error colour is not close to any accent", () => {
    const hue = (hex: string): number => Hct.fromInt(argbFromHex(hex)).hue;
    const distance = (a: number, b: number): number => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
    for (const accent of ["primary", "secondary", "tertiary"] as const) {
      expect(distance(hue(palette.error), hue(palette[accent])), accent).toBeGreaterThan(15);
    }
  });
});

describe("generated css", () => {
  it("tokens.css is up to date with the generator", () => {
    const committed = readFileSync(new URL("../tokens.css", import.meta.url), "utf8");
    expect(committed).toBe(buildCss());
  });

  it("defines every palette and the default one under :root", () => {
    const css = buildCss();
    for (const id of PALETTE_IDS) expect(css).toContain(`:root[data-palette="${id}"]`);
    expect(PALETTE_IDS).toContain(DEFAULT_PALETTE);
    expect(css).toContain(`default palette (${DEFAULT_PALETTE})`);
  });

  it("strengthens borders and fills and turns glass opaque when more contrast is asked for", () => {
    const css = buildCss();
    const block = css.split("@media (prefers-contrast: more)")[1] ?? "";
    expect(block).toContain("--color-hairline");
    expect(block).toContain("--color-outline-variant");
    expect(block).toContain("--glass-filter: none;");
  });

  it("collapses motion durations under reduced motion", () => {
    expect(buildCss()).toMatch(/prefers-reduced-motion: reduce[\s\S]*--motion-base: 0ms/);
  });

  it("turns glass opaque where blur is missing and under reduced transparency", () => {
    const css = buildCss();
    expect(css).toMatch(/@supports not \(\(backdrop-filter: blur\(1px\)\)[\s\S]*--glass-filter: none;/);
    expect(css).toMatch(/prefers-reduced-transparency: reduce[\s\S]*--color-glass-bar: var\(--color-surface-container-high\);[\s\S]*--glass-filter: none;/);
  });

  it("emits only custom properties inside the tokens layer", () => {
    const css = buildCss();
    expect(css).not.toMatch(/!important/);
    expect(css.match(/@layer tokens/g)).toHaveLength(1);
  });
});

describe("Nutri-Score colours", () => {
  it("every letter reads on its own fill (4.5:1), none is blue, and all are in the generated stylesheet", () => {
    const css = buildCss();
    for (const [grade, { fill, on }] of Object.entries(NUTRI_SCORE_COLOURS)) {
      expect(contrast(on, fill), grade).toBeGreaterThanOrEqual(4.5);
      const hct = Hct.fromInt(argbFromHex(fill));
      expect(hct.hue >= 200 && hct.hue <= 280 && hct.chroma > 8, `${grade} ${fill} is bluish`).toBe(false);
      expect(css).toContain(`--color-nutri-${grade}: ${fill};`);
      expect(css).toContain(`--color-nutri-${grade}-on: ${on};`);
    }
  });
});
