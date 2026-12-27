// Palette data only: no colour library, so the app can import it without bundling the generator.
/**
 * Palettes the user can choose from. Every colour role is derived from the seed; none is written
 * by hand. All palettes are dark and none contains blue (enforced by the tests).
 */
export interface PaletteSpec {
  readonly seed: string;
  /** Chroma of the primary accent (Material lifts it to about 36 whatever the seed). */
  readonly accentChroma?: number;
  /** Tone of the primary accent on the dark surface: 80 is Material's pastel, 70 is more saturated. */
  readonly primaryTone?: number;
  /** Chroma of the secondary accent (default: the primary's). */
  readonly secondaryChroma?: number;
  /** Hue (degrees) of the tertiary accent; Material would rotate the seed by 60 degrees, which can turn green into blue. */
  readonly tertiaryHue?: number;
  /** Chroma of the tertiary accent when it is customised (default 36). */
  readonly tertiaryChroma?: number;
  /** Chroma of the surfaces and neutral text: about 0 is pure grey, higher tints them towards the seed hue. */
  readonly neutralChroma?: number;
}

export const PALETTES = {
  // Ember: a saturated orange on espresso surfaces.
  vivid: { seed: "#FF6A13", accentChroma: 90, primaryTone: 72, secondaryChroma: 24, tertiaryHue: 95, tertiaryChroma: 60, neutralChroma: 6 },
  // Graphite: no colour at all, so the accent is light itself (a platinum far brighter than the text it sits beside).
  minimal: { seed: "#9A9A94", accentChroma: 3, primaryTone: 96, secondaryChroma: 4, tertiaryHue: 70, tertiaryChroma: 18, neutralChroma: 0.5 },
  // Forest: an emerald deeper than Material's pastel mint, on surfaces that carry a trace of it.
  forest: { seed: "#2F9E6A", accentChroma: 58, primaryTone: 74, secondaryChroma: 16, tertiaryHue: 80, neutralChroma: 6 },
} as const satisfies Record<string, PaletteSpec>;

export type PaletteId = keyof typeof PALETTES;
export const PALETTE_IDS = Object.keys(PALETTES) as readonly PaletteId[];
export const DEFAULT_PALETTE: PaletteId = "forest";

