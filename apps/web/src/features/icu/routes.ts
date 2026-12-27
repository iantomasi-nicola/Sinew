import type { RouteObject } from "react-router";
import { screen } from "../../shell/screen";

/** intervals.icu: one route per screen, each its own chunk, so the first download carries only this one list. */
export const icuRoutes: RouteObject[] = [
  { path: "/intervals", element: screen(async () => (await import("./Icu")).Icu) },
  { path: "/intervals/connect", element: screen(async () => (await import("./Connect")).Connect) },
  { path: "/intervals/activities", element: screen(async () => (await import("./Activities")).Activities) },
  { path: "/intervals/activities/:id", element: screen(async () => (await import("./ActivityDetail")).ActivityDetail) },
  { path: "/intervals/activities/:id/similar", element: screen(async () => (await import("./SimilarSessions")).SimilarSessions) },
  { path: "/intervals/send", element: screen(async () => (await import("./Send")).Send) },
  { path: "/intervals/planned", element: screen(async () => (await import("./Planned")).Planned) },
  { path: "/intervals/wellness", element: screen(async () => (await import("./Wellness")).Wellness) },
  { path: "/intervals/conflicts", element: screen(async () => (await import("./Conflicts")).Conflicts) },
  { path: "/intervals/removed", element: screen(async () => (await import("./Removed")).Removed) },
  { path: "/intervals/issues", element: screen(async () => (await import("./Issues")).Issues) },
];
