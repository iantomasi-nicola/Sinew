/** One icon set: outlines on a 24 px grid, 1.75 stroke, drawn with currentColor so they follow the text colour. */
const PATHS = {
  today: "M5 5.5h14a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1ZM8 3.5v4M16 3.5v4M4 10h16M8 14h3",
  food: "M7 3.5v7a2 2 0 0 0 4 0v-7M9 10.5V20.5M16.5 20.5V3.5c2.4 1.4 3.5 4 3.5 7.2 0 2.7-1.4 4.3-3.5 4.3",
  cart: "M3 4h2.4l2.1 10.6a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L20.3 7.5H6.1M8.6 19.5a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0ZM16.1 19.5a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0Z",
  body: "M3 12h3.8l2.4-6 4.6 12 2.4-6H21",
  more: "M4.6 12a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0ZM11.1 12a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0ZM17.6 12a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0Z",
  search: "M10.8 17.6a6.8 6.8 0 1 0 0-13.6 6.8 6.8 0 0 0 0 13.6ZM15.6 15.6 20 20",
  back: "m14.5 6-6 6 6 6",
  forward: "m9.5 6 6 6-6 6",
  plus: "M12 5v14M5 12h14",
  check: "m5 12.5 4.5 4.5L19 7.5",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z",
  account: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5c1.2-3.5 4.2-5.5 7.5-5.5s6.3 2 7.5 5.5",
  style: "M4 20h6V4H4v16ZM10 7.5l4.2-2.4 3 5.2L10 14.5M10 20l10-4.5V11",
  restore: "M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4M12 8v4l3 2",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { readonly name: IconName }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
