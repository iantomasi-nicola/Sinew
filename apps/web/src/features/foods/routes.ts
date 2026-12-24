import type { RouteObject } from "react-router";
import { screen } from "../../shell/screen";

const element = screen(async () => (await import("./FoodsRouter")).FoodsRouter);

/**
 * Foods and recipes load on demand as two groups: every screen inside has its own URL, but the first download only carries
 * this one line. Both groups are the same element: going from a food to a recipe does not start the component over.
 */
export const foodsRoutes: RouteObject[] = ["/foods/*", "/recipes/*"].map((path) => ({ path, element }));
