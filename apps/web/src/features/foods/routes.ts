import type { RouteObject } from "react-router";

/** Foods and recipes load on demand as two groups: every screen inside has its own URL, but the first download only carries these two lines. */
export const foodsRoutes: RouteObject[] = [
  { path: "/foods/*", lazy: async () => ({ Component: (await import("./FoodsRouter")).FoodsRouter }) },
  { path: "/recipes/*", lazy: async () => ({ Component: (await import("./FoodsRouter")).RecipesRouter }) },
];
