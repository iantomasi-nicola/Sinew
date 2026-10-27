/** One icon set on a 24 px grid, drawn with currentColor so it follows the text colour. */
const PATHS = {
  today: "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm2 5v2h10V9H7Zm0 4v2h6v-2H7Z",
  style: "M12 3a9 9 0 1 0 0 18c1.1 0 1.5-.8 1.1-1.6-.5-1 .1-2.4 1.4-2.4H17a4 4 0 0 0 4-4c0-5-4-10-9-10Zm-5 9a1.3 1.3 0 1 1 0-2.6A1.3 1.3 0 0 1 7 12Zm3-4a1.3 1.3 0 1 1 0-2.6A1.3 1.3 0 0 1 10 8Zm5 0a1.3 1.3 0 1 1 0-2.6A1.3 1.3 0 0 1 15 8Z",
  search: "M15.5 14h-.8l-.3-.3A6.5 6.5 0 1 0 14 15.5l.3.3v.8l5 5 1.5-1.5-5-5Zm-6 0a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Z",
  settings: "M19.4 13a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1L15 3.4h-4L10.7 6a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4L6.6 11a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1c.5.4 1.1.7 1.7 1l.3 2.6h4l.3-2.6c.6-.3 1.2-.6 1.7-1l2.4 1 2-3.4-2-1.6ZM12.9 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { readonly name: IconName }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
