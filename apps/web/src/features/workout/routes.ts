import type { RouteObject } from "react-router";
import { screen } from "../../shell/screen";

/**
 * Workout Live loads on demand: the choice screen and the session each have their own URL, and the first download only
 * carries this one line.
 */
export const workoutRoutes: RouteObject[] = [
  { path: "/workout", element: screen(async () => (await import("./Choose")).Choose) },
  { path: "/workout/live", handle: { focus: true }, element: screen(async () => (await import("./Live")).Live) },
];
