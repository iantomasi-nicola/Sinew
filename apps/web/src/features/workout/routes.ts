import type { RouteObject } from "react-router";

/**
 * Workout Live loads on demand: the choice screen and the session each have their own URL, and the first download only
 * carries this one line (the screens export themselves by name, which is what a lazy route reads).
 */
export const workoutRoutes: RouteObject[] = [
  { path: "/workout", lazy: async () => ({ Component: (await import("./Choose")).Choose }) },
  { path: "/workout/live", handle: { focus: true }, lazy: async () => ({ Component: (await import("./Live")).Live }) },
];
