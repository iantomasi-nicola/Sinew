import type { RouteObject } from "react-router";

/** intervals.icu: one route per screen, each its own chunk, so the first download carries only this one list. */
export const icuRoutes: RouteObject[] = [
  { path: "/intervals", lazy: async () => ({ Component: (await import("./Icu")).Icu }) },
  { path: "/intervals/connect", lazy: async () => ({ Component: (await import("./Connect")).Connect }) },
  { path: "/intervals/activities", lazy: async () => ({ Component: (await import("./Activities")).Activities }) },
  { path: "/intervals/planned", lazy: async () => ({ Component: (await import("./Planned")).Planned }) },
  { path: "/intervals/wellness", lazy: async () => ({ Component: (await import("./Wellness")).Wellness }) },
  { path: "/intervals/issues", lazy: async () => ({ Component: (await import("./Issues")).Issues }) },
];
