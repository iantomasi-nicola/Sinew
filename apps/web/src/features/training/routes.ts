import type { RouteObject } from "react-router";
import { screen } from "../../shell/screen";

/**
 * The training area loads on demand as one group: every screen inside has its own URL, but the first download only carries this one
 * line.
 */
export const trainingRoutes: RouteObject[] = [{ path: "/training/*", element: screen(async () => (await import("./TrainingRouter")).TrainingRouter) }];
