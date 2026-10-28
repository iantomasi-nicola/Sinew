import type { RouteObject } from "react-router";

/**
 * Foods and recipes load on demand as two groups: every screen inside has its own URL, but the first download only carries
 * this one line. The module exports its screen as `Component`, which is what a lazy route reads.
 */
export const foodsRoutes: RouteObject[] = ["/foods/*", "/recipes/*"].map((path) => ({ path, lazy: () => import("./FoodsRouter") }));
