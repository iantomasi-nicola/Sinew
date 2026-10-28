import type { RouteObject } from "react-router";

/**
 * The training area loads on demand as one group: every screen inside has its own URL, but the first download only carries this one
 * line. The module exports its screen as `Component`, which is what a lazy route reads.
 */
export const trainingRoutes: RouteObject[] = [{ path: "/training/*", lazy: () => import("./TrainingRouter") }];
