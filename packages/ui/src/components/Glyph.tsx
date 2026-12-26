/** The few glyphs the shared components need, on the same 24 px grid and with the same rules as the icon set of the app (apps/web/src/icons). */
const PATHS = {
  back: "m14.5 6-6 6 6 6",
  forward: "m9.5 6 6 6-6 6",
  down: "m6 9.5 6 6 6-6",
  close: "M6 6l12 12M18 6 6 18",
  search: "M10.8 17.6a6.8 6.8 0 1 0 0-13.6 6.8 6.8 0 0 0 0 13.6ZM15.6 15.6 20 20",
} as const;

export interface GlyphProps {
  readonly name: keyof typeof PATHS;
  /** Drawn size in px: the stroke is worked out from it, so a line is 1.75 px thick on screen at every size. */
  readonly size?: 16 | 20;
  readonly className?: string | undefined;
}

/** A drawing only: it is hidden from assistive technology, the name belongs to the action it sits in. */
export function Glyph({ name, size = 20, className }: GlyphProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={(1.75 * 24) / size} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
