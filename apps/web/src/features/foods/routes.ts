import type { RouteObject } from "react-router";

/**
 * Foods and recipes. Every screen has its own URL and loads on demand, so none of this is in the first download.
 * `/foods/new`, `/foods/off` and `/foods/off/:code` are more specific than `/foods/:id`, so they win.
 */
export const foodsRoutes: RouteObject[] = [
  { path: "/foods", lazy: async () => ({ Component: (await import("./FoodsPage")).FoodsPage }) },
  { path: "/foods/new", lazy: async () => ({ Component: (await import("./FoodEditPage")).FoodEditPage }) },
  { path: "/foods/off", lazy: async () => ({ Component: (await import("./off/OffSearchPage")).OffSearchPage }) },
  { path: "/foods/off/:code", lazy: async () => ({ Component: (await import("./off/OffPreviewPage")).OffPreviewPage }) },
  { path: "/foods/:id", lazy: async () => ({ Component: (await import("./FoodEditPage")).FoodEditPage }) },
  { path: "/recipes", lazy: async () => ({ Component: (await import("./RecipesPage")).RecipesPage }) },
  { path: "/recipes/new", lazy: async () => ({ Component: (await import("./RecipeEditPage")).RecipeEditPage }) },
  { path: "/recipes/:id", lazy: async () => ({ Component: (await import("./RecipeEditPage")).RecipeEditPage }) },
];
