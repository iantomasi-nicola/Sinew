import type { RouteObject } from "react-router";
import { foodsRoutes } from "./features/foods/routes";
import { icuRoutes } from "./features/icu/routes";
import { scaleRoutes } from "./features/scale/routes";
import { workoutRoutes } from "./features/workout/routes";
import { trainingRoutes } from "./features/training/routes";
import { AppShell } from "./shell/AppShell";

/** Screens that are a column of forms or lists keep a reading width on a desktop (the shell reads this from the matched route). */
const READING = { measure: "reading" } as const;

/** Every screen loads on demand, so the initial bundle is the shell alone. Every screen is a route with its own URL; the browser's Back button is the only history. */
export const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      {
        // A screen that fails to open (its chunk did not download) is said in words inside the shell, not as the router's raw error page.
        lazy: () => import("./routes/RouteError"),
        children: [
          {
            path: "/",
            lazy: async () => ({
              Component: (await import("./routes/Today")).Today,
            }),
          },
          {
            path: "/more",
            handle: READING,
            lazy: async () => ({
              Component: (await import("./routes/More")).More,
            }),
          },
          {
            path: "/style",
            lazy: async () => ({
              Component: (await import("./routes/StyleGuide")).StyleGuide,
            }),
          },
          {
            path: "/go",
            handle: READING,
            lazy: async () => ({ Component: (await import("./routes/Go")).Go }),
          },
          {
            path: "/settings",
            lazy: async () => ({
              Component: (await import("./routes/Settings")).Settings,
            }),
          },
          {
            path: "/settings/import/quarantine",
            handle: READING,
            lazy: async () => ({
              Component: (await import("./features/import/QuarantineScreen"))
                .QuarantineScreen,
            }),
          },
          {
            path: "/settings/restore",
            handle: READING,
            lazy: async () => ({
              Component: (await import("./routes/Restore")).Restore,
            }),
          },
          {
            path: "/account",
            handle: READING,
            lazy: async () => ({
              Component: (await import("./routes/Account")).Account,
            }),
          },
          {
            path: "/account/link",
            handle: READING,
            lazy: async () => ({
              Component: (await import("./routes/AccountLink")).AccountLink,
            }),
          },
          {
            path: "/pantry",
            lazy: async () => ({
              Component: (await import("./features/pantry/Pantry")).Pantry,
            }),
          },
          {
            path: "/pantry/:foodId",
            lazy: async () => ({
              Component: (await import("./features/pantry/PantryFood"))
                .PantryFood,
            }),
          },
          {
            path: "/shopping",
            lazy: async () => ({
              Component: (await import("./features/shopping/Shopping"))
                .Shopping,
            }),
          },
          {
            path: "/shopping/store",
            lazy: async () => ({
              Component: (await import("./features/shopping/StoreMode"))
                .StoreMode,
            }),
          },
          {
            path: "/meals",
            lazy: async () => ({
              Component: (await import("./features/mealplan/MealPlan"))
                .MealPlan,
            }),
          },
          {
            path: "/checkin",
            lazy: async () => ({
              Component: (await import("./features/checkin/Checkin")).Checkin,
            }),
          },
          {
            path: "/progress",
            lazy: async () => ({
              Component: (await import("./features/progress/Progress"))
                .Progress,
            }),
          },
          {
            path: "/progress/photos",
            lazy: async () => ({
              Component: (await import("./features/progress/photos/Photos"))
                .Photos,
            }),
          },
          {
            path: "/energy",
            lazy: async () => ({
              Component: (await import("./features/progress/Energy")).Energy,
            }),
          },
          {
            path: "/report",
            lazy: async () => ({
              Component: (await import("./features/report/Report")).Report,
            }),
          },
          {
            path: "/energy/profile",
            lazy: async () => ({
              Component: (await import("./features/progress/Profile")).Profile,
            }),
          },
          {
            path: "/import/*",
            handle: READING,
            lazy: () => import("./features/import/ImportRouter"),
          },
          ...foodsRoutes,
          ...[...icuRoutes, ...scaleRoutes].map((route) => ({
            ...route,
            handle: READING,
          })),
          ...workoutRoutes,
          {
            path: "/training/race",
            lazy: async () => ({
              Component: (await import("./features/race/Race")).Race,
            }),
          },
          ...trainingRoutes,
          {
            path: "/calendar",
            lazy: async () => ({
              Component: (await import("./features/calendar/Calendar"))
                .Calendar,
            }),
          },
          {
            path: "*",
            handle: READING,
            lazy: async () => ({
              Component: (await import("./routes/NotFound")).NotFound,
            }),
          },
        ],
      },
    ],
  },
];
