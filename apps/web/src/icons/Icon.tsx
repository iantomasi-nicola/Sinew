/**
 * The one icon set: outlines on a 24 px grid, 2 px of live area around each glyph, 1.75 stroke, round caps and joins, corners of 1 (small
 * objects) to 2 (frames), drawn with currentColor so they follow the text colour. A glyph is ONE path (cheap in the bundle) and says what it
 * does, not what it looks like: nothing here is a generic frame. The drawing grid is square, so a glyph is added here and nowhere else
 * (no inline `<svg>` in a screen). `docs/DESIGN_SYSTEM.md` («Icone») lists the rules and what each glyph is for.
 */
const PATHS = {
  today: "M5 5.5h14a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1ZM8 3.5v4M16 3.5v4M4 10h16M8 14h3",
  food: "M7 3.5v7a2 2 0 0 0 4 0v-7M9 10.5V20.5M16.5 20.5V3.5c2.4 1.4 3.5 4 3.5 7.2 0 2.7-1.4 4.3-3.5 4.3",
  cart: "M3 4h2.4l2.1 10.6a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L20.3 7.5H6.1M8.6 19.5a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0ZM16.1 19.5a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0Z",
  body: "M3 12h3.8l2.4-6 4.6 12 2.4-6H21",
  train: "M6.5 7v10M3.5 9.5v5M17.5 7v10M20.5 9.5v5M6.5 12h11",
  more: "M4.6 12a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0ZM11.1 12a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0ZM17.6 12a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0Z",
  search: "M10.8 17.6a6.8 6.8 0 1 0 0-13.6 6.8 6.8 0 0 0 0 13.6ZM15.6 15.6 20 20",
  back: "m14.5 6-6 6 6 6",
  panel: "M4.5 5h15a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM9.5 5v14",
  forward: "m9.5 6 6 6-6 6",
  scale: "M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v12.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 5 4.5ZM8 10a5.5 5.5 0 0 1 8 0l-2 2.3a2.6 2.6 0 0 0-4 0L8 10Z",
  trend: "M4 19.5h16M5 15l4.5-4.5 3.5 3 6-6.5M15 7h4v4",
  energy: "M13 3 5.5 13.5H12L11 21l7.5-10.5H12L13 3Z",
  recipe: "M6 4.5h10.5a2 2 0 0 1 2 2V20H8a2 2 0 0 1-2-2V4.5ZM6 18a2 2 0 0 1 2-2h10.5M9.5 8.5h5.5M9.5 11.5h3.5",
  pantry: "M4.5 8.5h15V19a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1V8.5ZM3.5 4.5h17v4h-17v-4ZM10 12.5h4",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  paste: "M9 4.5h6a1 1 0 0 1 1 1V7H8V5.5a1 1 0 0 1 1-1ZM8 5.5H6.5a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V6.5a1 1 0 0 0-1-1H16M9 12.5h6M9 16h4",
  trash: "M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5",
  check: "m5 12.5 4.5 4.5L19 7.5",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z",
  account: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5c1.2-3.5 4.2-5.5 7.5-5.5s6.3 2 7.5 5.5",
  style: "M4 20h6V4H4v16ZM10 7.5l4.2-2.4 3 5.2L10 14.5M10 20l10-4.5V11",
  barcode: "M4 6v12M7.5 6v12M11 6v12M14.5 6v12M18 6v12M20.5 6v12M4 4.5h16M4 19.5h16",
  keyboard: "M4 7h16a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1ZM7 10.5h.01M10 10.5h.01M13 10.5h.01M16 10.5h.01M8 14h8",
  camera: "M4.5 7.5h3l1.5-2.5h6l1.5 2.5h3a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1ZM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z",
  image: "M5 4.5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1ZM4 16l4.5-4.5 3.5 3.5 2.5-2.5L20 17M9 9.5h.01",
  sparkle: "M12 3.5 13.9 9l5.6 1.9-5.6 1.9L12 18.5l-1.9-5.7L4.5 10.9 10.1 9 12 3.5ZM18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z",
  template: "M5 4.5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1ZM4 9.2h16M9.5 9.2v10.3M4 14.4h5.5",
  undo: "M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
  redo: "m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13",
  week: "M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM4 9.5h16M9.3 9.5V20M14.7 9.5V20",
  swap: "M7.5 4 4 7.5 7.5 11M4 7.5h13M16.5 13l3.5 3.5-3.5 3.5M20 16.5H7",
  clear: "M4 7h9M4 12h6M4 17h9M15 12.2l5 5M20 12.2l-5 5",
  copy: "M9.5 8.5h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1ZM15.5 8.5V5.5a1 1 0 0 0-1-1h-9a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3",
  supplement: "m10.2 20.2-6-6a4.2 4.2 0 0 1 6-6l6 6a4.2 4.2 0 0 1-6 6ZM7.2 11.2l6 6M14 12l3.4-3.4M17.4 8.6 19 7",
  flag: "M6 20.5V4M6 5h11.5l-2.2 3.8 2.2 3.7H6",
  refresh: "M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  unknown: "M9.2 9.2a2.9 2.9 0 1 1 4.2 2.6c-.9.5-1.4 1-1.4 2.2M12 17.5h.01",
  pending: "M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 8v4l2.5 1.5",
  restore: "M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4M12 8v4l3 2",
} as const;

export type IconName = keyof typeof PATHS;

/** `size` is in px; the stroke grows as the glyph shrinks, so every icon keeps the same visual weight at 16, 20 and 24. */
export function Icon({ name, size = 24 }: { readonly name: IconName; readonly size?: 16 | 20 | 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={(1.75 * 24) / size} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
