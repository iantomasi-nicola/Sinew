// Palette data only: no colour library, so the app can import it without bundling the generator.
/**
 * Palettes the user can choose from. Every colour role is derived from the seed; none is written
 * by hand. All palettes are dark and none contains blue (enforced by the tests).
 */
export interface PaletteSpec {
  readonly seed: string;
  /** Hue (degrees) of the tertiary accent; Material would rotate the seed by 60 degrees, which turns green into blue. */
  readonly tertiaryHue?: number;
  /**
   * Chroma of the primary and secondary accents. Material lifts the seed's chroma to about 36 even for
   * a grey seed; a low value here keeps the accents close to neutral.
   */
  readonly accentChroma?: number;
  /** Chroma of the tertiary accent when it is customised (default 36). */
  readonly tertiaryChroma?: number;
}

export const PALETTES = {
  vivid: { seed: "#E8336D" },
  minimal: { seed: "#8B8F7C", accentChroma: 8, tertiaryHue: 65, tertiaryChroma: 20 },
  forest: { seed: "#2F9E6A", tertiaryHue: 80 },
} as const satisfies Record<string, PaletteSpec>;

export type PaletteId = keyof typeof PALETTES;
export const PALETTE_IDS = Object.keys(PALETTES) as readonly PaletteId[];
export const DEFAULT_PALETTE: PaletteId = "forest";

