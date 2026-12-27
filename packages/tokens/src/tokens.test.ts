import { argbFromHex, Hct } from "@material/material-color-utilities";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildCss, buildPalette, MEANING_COLOURS, NUTRI_SCORE_COLOURS, SCALE, type ColorRole } from "./generate";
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

/** Blue by HSL (190-260 degrees, as the design rule is written) or by the perceptual hue of HCT (200-285); near-greys have no hue. */
function isBluish(hex: string): boolean {
  const [r, g, b] = [0, 1, 2].map((i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  const sextant = range === 0 ? 0 : max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  const hct = Hct.fromInt(argbFromHex(hex));
  return (range > 0.03 && sextant * 60 >= 190 && sextant * 60 <= 260) || (hct.hue >= 200 && hct.hue <= 285 && hct.chroma > 5);
}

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

  it("no visible colour sits in the blue hue band, in either way of counting hues", () => {
    for (const [role, hex] of Object.entries(palette)) expect(isBluish(hex), `${role} ${hex}`).toBe(false);
  });

  /** The light on the top edge of a panel (`--color-sheen`, 4%) lies under the text: it must not cost it its contrast. */
  it("text reads on a lit panel", () => {
    for (const base of ["surfaceContainerLow", "surfaceContainer", "surfaceContainerHigh"] as const) {
      const lit = mix(palette.onSurface, palette[base], 0.04);
      for (const text of ["onSurface", "onSurfaceVariant", "primary", "error"] as const) expect(contrast(palette[text], lit), `${text} on lit ${base}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("states and macronutrients read as text on the panels and stand out as bars on their track", () => {
    for (const [name, hex] of Object.entries(MEANING_COLOURS)) {
      for (const base of ["surfaceContainerLowest", "surfaceContainerLow", "surfaceContainer"] as const) expect(contrast(hex, palette[base]), `${name} on ${base}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(hex, palette.surfaceContainerHighest), `${name} on a track`).toBeGreaterThanOrEqual(3);
    }
  });

  it("the levels of the page are steps an eye can see: page, panel, nested block, control", () => {
    const tone = (role: ColorRole): number => Hct.fromInt(argbFromHex(palette[role])).tone;
    const steps: ColorRole[] = ["surfaceContainerLowest", "surfaceContainerLow", "surfaceContainer", "surfaceContainerHigh", "surfaceContainerHighest"];
    steps.slice(1).forEach((role, i) => expect(tone(role) - tone(steps[i] as ColorRole), role).toBeGreaterThanOrEqual(3.5));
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
    const block = buildCss().split("@media (prefers-reduced-motion: reduce)")[1]?.split("@supports")[0] ?? "";
    for (const name of Object.keys(SCALE.motion).filter((k) => k !== "instant")) expect(block).toContain(`--motion-${name}: 0ms;`);
    expect(block).toContain("--press-scale: 1;");
  });

  it("a pressed control gives way by 2% at most", () => {
    expect(Number(/--press-scale: ([\d.]+);/.exec(buildCss())?.[1])).toBeGreaterThanOrEqual(0.98);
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

describe("colours with a meaning", () => {
  /** Machado et al. 2009, severity 1, on linear RGB: what a person without red or green cones sees. */
  const CVD = {
    normal: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
    deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  } as const;

  function lab(hex: string, m: readonly number[]): readonly [number, number, number] {
    const lin = [0, 1, 2].map((i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    const row = (i: number): number => Math.min(1, Math.max(0, (m[i] ?? 0) * lin[0] + (m[i + 1] ?? 0) * lin[1] + (m[i + 2] ?? 0) * lin[2]));
    const [r, g, b] = [row(0), row(3), row(6)];
    const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const [x, y, z] = [f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), f(0.2126 * r + 0.7152 * g + 0.0722 * b), f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)];
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }

  it.each(Object.entries(CVD))("the three macronutrients stay apart (%s vision)", (_name, matrix) => {
    const macros = [MEANING_COLOURS["macro-protein"], MEANING_COLOURS["macro-carbs"], MEANING_COLOURS["macro-fat"]].map((hex) => lab(hex, matrix));
    for (const [i, j] of [[0, 1], [0, 2], [1, 2]] as const) {
      const [a, b] = [macros[i], macros[j]];
      if (a === undefined || b === undefined) throw new Error("three macros expected");
      expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), `${String(i)}-${String(j)}`).toBeGreaterThan(20);
    }
  });

  it("none is blue", () => {
    for (const [name, hex] of Object.entries(MEANING_COLOURS)) expect(isBluish(hex), name).toBe(false);
  });
});

describe("Nutri-Score colours", () => {
  it("every letter reads on its own fill (4.5:1), none is blue, and all are in the generated stylesheet", () => {
    const css = buildCss();
    for (const [grade, { fill, on }] of Object.entries(NUTRI_SCORE_COLOURS)) {
      expect(contrast(on, fill), grade).toBeGreaterThanOrEqual(4.5);
      expect(isBluish(fill), `${grade} ${fill} is bluish`).toBe(false);
      expect(css).toContain(`--color-nutri-${grade}: ${fill};`);
      expect(css).toContain(`--color-nutri-${grade}-on: ${on};`);
    }
  });
});
