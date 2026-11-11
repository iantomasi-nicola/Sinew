import type { RouteObject } from "react-router";
import { foodsRoutes } from "./features/foods/routes";
import { icuRoutes } from "./features/icu/routes";
import { scaleRoutes } from "./features/scale/routes";
import { workoutRoutes } from "./features/workout/routes";
import { trainingRoutes } from "./features/training/routes";
import { AppShell } from "./shell/AppShell";

/** Every screen loads on demand, so the initial bundle is the shell alone. Every screen is a route with its own URL; the browser's Back button is the only history. */
export const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      { path: "/", lazy: async () => ({ Component: (await import("./routes/Today")).Today }) },
      { path: "/more", lazy: async () => ({ Component: (await import("./routes/More")).More }) },
      { path: "/style", lazy: async () => ({ Component: (await import("./routes/StyleGuide")).StyleGuide }) },
      { path: "/go", lazy: async () => ({ Component: (await import("./routes/Go")).Go }) },
      { path: "/settings", lazy: async () => ({ Component: (await import("./routes/Settings")).Settings }) },
      { path: "/settings/import/quarantine", lazy: async () => ({ Component: (await import("./features/import/QuarantineScreen")).QuarantineScreen }) },
      { path: "/settings/restore", lazy: async () => ({ Component: (await import("./routes/Restore")).Restore }) },
      { path: "/account", lazy: async () => ({ Component: (await import("./routes/Account")).Account }) },
      { path: "/account/link", lazy: async () => ({ Component: (await import("./routes/AccountLink")).AccountLink }) },
      { path: "/pantry", lazy: async () => ({ Component: (await import("./features/pantry/Pantry")).Pantry }) },
      { path: "/pantry/:foodId", lazy: async () => ({ Component: (await import("./features/pantry/PantryFood")).PantryFood }) },
      { path: "/shopping", lazy: async () => ({ Component: (await import("./features/shopping/Shopping")).Shopping }) },
      { path: "/shopping/store", lazy: async () => ({ Component: (await import("./features/shopping/StoreMode")).StoreMode }) },
      { path: "/meals", lazy: async () => ({ Component: (await import("./features/mealplan/MealPlan")).MealPlan }) },
      { path: "/checkin", lazy: async () => ({ Component: (await import("./features/checkin/Checkin")).Checkin }) },
      { path: "/progress", lazy: async () => ({ Component: (await import("./features/progress/Progress")).Progress }) },
      { path: "/progress/photos", lazy: async () => ({ Component: (await import("./features/progress/photos/Photos")).Photos }) },
      { path: "/energy", lazy: async () => ({ Component: (await import("./features/progress/Energy")).Energy }) },
      { path: "/report", lazy: async () => ({ Component: (await import("./features/report/Report")).Report }) },
      { path: "/energy/profile", lazy: async () => ({ Component: (await import("./features/progress/Profile")).Profile }) },
      { path: "/import/*", lazy: () => import("./features/import/ImportRouter") },
      ...foodsRoutes,
      ...icuRoutes,
      ...scaleRoutes,
      ...workoutRoutes,
      { path: "/training/race", lazy: async () => ({ Component: (await import("./features/race/Race")).Race }) },
      ...trainingRoutes,
      { path: "/calendar", lazy: async () => ({ Component: (await import("./features/calendar/Calendar")).Calendar }) },
      { path: "*", lazy: async () => ({ Component: (await import("./routes/NotFound")).NotFound }) },
    ],
  },
];
