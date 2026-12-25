import { argbFromHex, hexFromArgb, Hct, themeFromSourceColor, TonalPalette } from "@material/material-color-utilities";
import { DEFAULT_PALETTE, PALETTE_IDS, PALETTES, type PaletteId, type PaletteSpec } from "./palettes.ts";

/** Material 3 roles taken from the generated dark scheme. */
const SCHEME_ROLES = [
  "primary", "onPrimary", "primaryContainer", "onPrimaryContainer",
  "secondary", "onSecondary", "secondaryContainer", "onSecondaryContainer",
  "tertiary", "onTertiary", "tertiaryContainer", "onTertiaryContainer",
  "error", "onError", "errorContainer", "onErrorContainer",
  "onSurface", "onSurfaceVariant", "outline", "outlineVariant",
  "inverseSurface", "inverseOnSurface", "inversePrimary",
] as const;

/** Surface tones in the Material 3 dark scheme (tone 6 is the base surface). */
const SURFACE_TONES = {
  surface: 6,
  surfaceContainerLowest: 4,
  surfaceContainerLow: 10,
  surfaceContainer: 12,
  surfaceContainerHigh: 17,
  surfaceContainerHighest: 22,
} as const;

export type ColorRole = (typeof SCHEME_ROLES)[number] | keyof typeof SURFACE_TONES;
export type Palette = Readonly<Record<ColorRole, string>>;

/** Roles of each accent family, in the order of the dark-scheme tones Material 3 assigns to them. */
const ACCENT_FAMILIES = {
  primary: ["primary", "onPrimary", "primaryContainer", "onPrimaryContainer"],
  secondary: ["secondary", "onSecondary", "secondaryContainer", "onSecondaryContainer"],
  tertiary: ["tertiary", "onTertiary", "tertiaryContainer", "onTertiaryContainer"],
} as const;
const ACCENT_TONES = [80, 20, 30, 90] as const;

function setAccent(
  out: Record<string, string>,
  family: keyof typeof ACCENT_FAMILIES,
  hue: number,
  chroma: number,
  mainTone: number = ACCENT_TONES[0],
): void {
  const palette = TonalPalette.fromHueAndChroma(hue, chroma);
  const tones = [mainTone, ACCENT_TONES[1], ACCENT_TONES[2], ACCENT_TONES[3]];
  ACCENT_FAMILIES[family].forEach((role, i) => {
    const tone = tones[i];
    if (tone === undefined) throw new Error("accent tone table is out of step with the role table");
    out[role] = hexFromArgb(palette.tone(tone));
  });
}

/** Neutral roles drawn from a chosen chroma, so surfaces and text can be pure grey or tinted. */
function setNeutrals(out: Record<string, string>, hue: number, chroma: number): void {
  const neutral = TonalPalette.fromHueAndChroma(hue, chroma);
  const variant = TonalPalette.fromHueAndChroma(hue, chroma * 1.5);
  for (const [role, tone] of Object.entries(SURFACE_TONES)) out[role] = hexFromArgb(neutral.tone(tone));
  out["onSurface"] = hexFromArgb(neutral.tone(90));
  out["inverseSurface"] = hexFromArgb(neutral.tone(90));
  out["inverseOnSurface"] = hexFromArgb(neutral.tone(20));
  out["onSurfaceVariant"] = hexFromArgb(variant.tone(80));
  out["outline"] = hexFromArgb(variant.tone(60));
  out["outlineVariant"] = hexFromArgb(variant.tone(30));
}

export function buildPalette(spec: PaletteSpec): Palette {
  const theme = themeFromSourceColor(argbFromHex(spec.seed));
  const dark = theme.schemes.dark.toJSON() as unknown as Record<string, number>;
  const out: Record<string, string> = {};
  for (const role of SCHEME_ROLES) {
    const argb = dark[role];
    if (argb === undefined) throw new Error(`Material scheme has no role ${role}`);
    out[role] = hexFromArgb(argb);
  }
  const seedHue = Hct.fromInt(argbFromHex(spec.seed)).hue;
  if (spec.accentChroma !== undefined) setAccent(out, "primary", seedHue, spec.accentChroma, spec.primaryTone);
  if (spec.accentChroma !== undefined || spec.secondaryChroma !== undefined) {
    setAccent(out, "secondary", seedHue, spec.secondaryChroma ?? spec.accentChroma ?? 16);
  }
  if (spec.tertiaryHue !== undefined) setAccent(out, "tertiary", spec.tertiaryHue, spec.tertiaryChroma ?? 36);
  for (const [role, tone] of Object.entries(SURFACE_TONES)) out[role] = hexFromArgb(theme.palettes.neutral.tone(tone));
  if (spec.neutralChroma !== undefined) setNeutrals(out, seedHue, spec.neutralChroma);
  return out as Palette;
}

/** Non-colour tokens. 4 px grid, rem units so the layout follows the user's font size. */
export const SCALE = {
  space: { "1": "0.25rem", "2": "0.5rem", "3": "0.75rem", "4": "1rem", "5": "1.25rem", "6": "1.5rem", "8": "2rem", "10": "2.5rem", "12": "3rem", "16": "4rem" },
  /** Contained radii: small marks 4 px, controls 10 px, panels 14 px, floating glass 22 px; `full` only for dots. */
  radius: { xs: "0.25rem", s: "0.5rem", m: "0.625rem", l: "0.875rem", xl: "1.375rem", full: "999px" },
  font: {
    sans: '"Roboto Flex", system-ui, -apple-system, "Segoe UI", sans-serif',
    mono: 'ui-monospace, "SFMono-Regular", "Roboto Mono", Menlo, monospace',
  },
  /** Type scale. Inputs stay at 1rem so that phones do not zoom into a field. */
  type: {
    eyebrow: "0.6875rem",
    caption: "0.8125rem",
    label: "0.875rem",
    body: "0.9375rem",
    input: "1rem",
    "title-s": "1rem",
    title: "1.125rem",
    figure: "1.375rem",
    headline: "1.625rem",
    display: "2.75rem",
  },
  weight: { regular: "400", medium: "520", strong: "600", display: "430" },
  leading: { tight: "1.15", snug: "1.3", body: "1.45" },
  tracking: { eyebrow: "0.09em", tight: "-0.015em", display: "-0.03em" },
  motion: { instant: "0ms", fast: "120ms", base: "220ms", slow: "360ms" },
  easing: { standard: "cubic-bezier(0.2, 0, 0, 1)", emphasized: "cubic-bezier(0.3, 0, 0, 1)" },
  z: { base: "0", sticky: "10", sheet: "20", toast: "30" },
  touch: "2.75rem",
  /** Glass: translucent layers over the content with a light hairline; collapsed to opaque where blur is missing or unwanted. */
  glass: { blur: "1.5rem", saturate: "1.6" },
  layout: { content: "46rem", measure: "72ch", wide: "76rem", rail: "4.5rem", sidebar: "16rem", topbar: "3.5rem", navbar: "4.25rem", "bottom-inset": "0rem" },
} as const;

/** Colours derived from the palette roles: they follow the chosen palette because they are computed on the same element. */
const DERIVED_COLOURS = {
  "glass-bar": "color-mix(in srgb, var(--color-surface-container-high) 72%, transparent)",
  "glass-header": "color-mix(in srgb, var(--color-surface-container-lowest) 78%, transparent)",
  "glass-sheet": "color-mix(in srgb, var(--color-surface-container) 86%, transparent)",
  hairline: "color-mix(in srgb, var(--color-on-surface) 12%, transparent)",
  fill: "color-mix(in srgb, var(--color-on-surface) 7%, transparent)",
  "accent-fill": "color-mix(in srgb, var(--color-primary) 16%, transparent)",
  ambient: "color-mix(in srgb, var(--color-primary) 7%, transparent)",
} as const;

/** Borders and fills raised for people who ask the system for more contrast. */
const MORE_CONTRAST = [
  "--color-hairline: color-mix(in srgb, var(--color-on-surface) 55%, transparent);",
  "--color-outline-variant: var(--color-on-surface-variant);",
  "--color-fill: color-mix(in srgb, var(--color-on-surface) 14%, transparent);",
  "--color-accent-fill: color-mix(in srgb, var(--color-primary) 26%, transparent);",
] as const;

/**
 * The Nutri-Score scale: a fixed label of the product world (green to red), the same in every palette, never blue.
 * Each step pairs a fill with the text colour that reads on it (4.5:1 or more), and the letter is always written.
 */
export const NUTRI_SCORE_COLOURS = {
  a: { fill: "#0B7A3E", on: "#FFFFFF" },
  b: { fill: "#8CC63F", on: "#10200A" },
  c: { fill: "#F4CE3A", on: "#241C00" },
  d: { fill: "#F29B38", on: "#2A1500" },
  e: { fill: "#C23B27", on: "#FFFFFF" },
} as const;

/** Opaque stand-ins for the glass colours, used without backdrop blur or with reduced transparency. */
const GLASS_FALLBACK = {
  "glass-bar": "var(--color-surface-container-high)",
  "glass-header": "var(--color-surface-container-lowest)",
  "glass-sheet": "var(--color-surface-container)",
} as const;

/** The one shadow of the system, under floating glass only: a light hairline and a soft drop. */
const ELEVATION_FLOAT = "0 0 0 0.03125rem var(--color-hairline), 0 0.75rem 2rem rgb(0 0 0 / 0.45)";

/** Layout breakpoints in px (phone < tablet < desktop); used by media queries and tests. */
export const BREAKPOINTS = { tablet: 600, desktop: 1100 } as const;

const kebab = (s: string): string => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function colorLines(id: PaletteId): string[] {
  const spec: PaletteSpec = PALETTES[id];
  return Object.entries(buildPalette(spec)).map(([role, value]) => `--color-${kebab(role)}: ${value};`);
}

const indent = (lines: readonly string[], spaces: number): string => lines.map((l) => `${" ".repeat(spaces)}${l}`).join("\n");

export function buildCss(): string {
  const scale: string[] = [];
  for (const [k, v] of Object.entries(SCALE.space)) scale.push(`--space-${k}: ${v};`);
  for (const [k, v] of Object.entries(SCALE.radius)) scale.push(`--radius-${k}: ${v};`);
  scale.push(`--font-sans: ${SCALE.font.sans};`, `--font-mono: ${SCALE.font.mono};`);
  for (const [k, v] of Object.entries(SCALE.type)) scale.push(`--font-size-${k}: ${v};`);
  for (const [k, v] of Object.entries(SCALE.weight)) scale.push(`--font-weight-${k}: ${v};`);
  for (const [k, v] of Object.entries(SCALE.leading)) scale.push(`--leading-${k}: ${v};`);
  for (const [k, v] of Object.entries(SCALE.tracking)) scale.push(`--tracking-${k}: ${v};`);
  for (const [k, v] of Object.entries(SCALE.motion)) scale.push(`--motion-${k}: ${v};`);
  for (const [k, v] of Object.entries(SCALE.easing)) scale.push(`--easing-${k}: ${v};`);
  for (const [k, v] of Object.entries(SCALE.z)) scale.push(`--z-${k}: ${v};`);
  scale.push(`--touch-target: ${SCALE.touch};`);
  scale.push(`--glass-blur: ${SCALE.glass.blur};`, `--glass-saturate: ${SCALE.glass.saturate};`);
  scale.push("--glass-filter: saturate(var(--glass-saturate)) blur(var(--glass-blur));");
  for (const [k, v] of Object.entries(SCALE.layout)) scale.push(`--layout-${k}: ${v};`);
  for (const [k, v] of Object.entries(DERIVED_COLOURS)) scale.push(`--color-${k}: ${v};`);
  for (const [grade, pair] of Object.entries(NUTRI_SCORE_COLOURS)) scale.push(`--color-nutri-${grade}: ${pair.fill};`, `--color-nutri-${grade}-on: ${pair.on};`);
  scale.push(`--elevation-float: ${ELEVATION_FLOAT};`);
  const opaque = [...Object.entries(GLASS_FALLBACK).map(([k, v]) => `--color-${k}: ${v};`), "--glass-filter: none;"];

  const chosen = PALETTE_IDS.map((id) => `  :root[data-palette="${id}"] {\n${indent(colorLines(id), 4)}\n  }`).join("\n\n");
  return `/* Generated by packages/tokens. Do not edit: run \`pnpm --filter @sinew/tokens build\`. */
@layer tokens {
  /* Scale tokens and the default palette (${DEFAULT_PALETTE}). */
  :root {
    color-scheme: dark;
${indent(scale, 4)}
${indent(colorLines(DEFAULT_PALETTE), 4)}
  }

  /* One block per palette, chosen with <html data-palette="...">. */
${chosen}

  /* Reduced motion is one switch: every duration collapses to zero. */
  @media (prefers-reduced-motion: reduce) {
    :root {
      --motion-fast: 0ms;
      --motion-base: 0ms;
      --motion-slow: 0ms;
    }
  }

  /* Glass is one switch too: opaque layers where blur is missing or transparency is unwanted. */
  @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    :root {
${indent(opaque, 6)}
    }
  }
  @media (prefers-reduced-transparency: reduce) {
    :root {
${indent(opaque, 6)}
    }
  }

  /* More contrast asked for by the system: stronger borders and fills, opaque glass. */
  @media (prefers-contrast: more) {
    :root {
${indent(opaque, 6)}
${indent(MORE_CONTRAST, 6)}
    }
  }
}
`;
}
