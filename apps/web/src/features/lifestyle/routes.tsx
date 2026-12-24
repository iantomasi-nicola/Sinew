import type { RouteObject } from "react-router";

/** The lifestyle screens live under Body (`/progress/...`). Each is a lazy chunk, so the initial bundle does not grow. */
export const lifestyleRoutes: RouteObject[] = [
  { path: "/progress/journal", lazy: async () => ({ Component: (await import("./Journal")).Journal }) },
  { path: "/progress/wellbeing", lazy: async () => ({ Component: (await import("./Wellbeing")).Wellbeing }) },
  { path: "/progress/soreness", lazy: async () => ({ Component: (await import("./Soreness")).Soreness }) },
];
