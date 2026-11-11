import type { IconName } from "../icons/Icon";
import type { MessageKey } from "../i18n/messages";

export interface Page {
  readonly to: string;
  readonly label: MessageKey;
}

export interface Destination {
  readonly id: "today" | "food" | "shopping" | "body" | "more";
  /** Where the destination opens: its first page, or its index. */
  readonly to: string;
  readonly label: MessageKey;
  readonly icon: IconName;
  /** The pages of the destination; with two or more they are listed under it (sidebar) or as tabs on top (phone, tablet). */
  readonly pages: readonly Page[];
  /** Tabs on top of the pages (phone and tablet); `false` when an index page lists them instead. */
  readonly tabs: boolean;
  /** Further paths that belong to the destination without being one of its pages. */
  readonly also: readonly string[];
}

/**
 * The map of the app, the single source for the bottom bar, the rail, the sidebar, the tabs and search-and-go.
 * Five destinations at most, so the phone bar never scrolls or hides items. URLs never change here: only grouping.
 */
export const DESTINATIONS: readonly Destination[] = [
  { id: "today", to: "/", label: "nav.today", icon: "today", pages: [], tabs: false, also: [] },
  {
    id: "food",
    to: "/meals",
    label: "nav.food",
    icon: "food",
    pages: [
      { to: "/meals", label: "nav.meals" },
      { to: "/foods", label: "nav.foods" },
      { to: "/recipes", label: "nav.recipes" },
      { to: "/pantry", label: "nav.pantry" },
    ],
    tabs: true,
    also: [],
  },
  { id: "shopping", to: "/shopping", label: "nav.shopping", icon: "cart", pages: [], tabs: false, also: [] },
  {
    id: "body",
    to: "/checkin",
    label: "nav.body",
    icon: "body",
    pages: [
      { to: "/checkin", label: "nav.checkin" },
      { to: "/progress", label: "nav.progress" },
      { to: "/energy", label: "nav.energy" },
      { to: "/report", label: "nav.report" },
      { to: "/workout", label: "nav.workout" },
      { to: "/training", label: "nav.training" },
      { to: "/calendar", label: "nav.calendar" },
    ],
    tabs: true,
    also: [],
  },
  {
    id: "more",
    to: "/more",
    label: "nav.more",
    icon: "more",
    pages: [
      { to: "/settings", label: "nav.settings" },
      { to: "/account", label: "nav.account" },
      { to: "/style", label: "nav.styleGuide" },
    ],
    tabs: false,
    also: ["/more", "/go"],
  },
];

/** True when `pathname` is `base` or a page under it (`/pantry` covers `/pantry/42`, not `/pantryx`). */
export function isUnder(pathname: string, base: string): boolean {
  if (base === "/") return pathname === "/";
  return pathname === base || pathname.startsWith(`${base}/`);
}

/** The destination a URL belongs to, or `null` (an unknown URL). */
export function destinationOf(pathname: string): Destination | null {
  return DESTINATIONS.find((d) => isUnder(pathname, d.to) || d.pages.some((p) => isUnder(pathname, p.to)) || d.also.some((a) => isUnder(pathname, a))) ?? null;
}
