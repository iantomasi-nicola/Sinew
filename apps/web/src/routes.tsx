import { Navigate, useRoutes, type RouteObject } from "react-router";
import { foodsRoutes } from "./features/foods/routes";
import { gearRoutes } from "./features/gear/routes";
import { icuRoutes } from "./features/icu/routes";
import { weatherRoutes } from "./features/weather/routes";
import { scaleRoutes } from "./features/scale/routes";
import { workoutRoutes } from "./features/workout/routes";
import { trainingRoutes } from "./features/training/routes";
import { AppShell } from "./shell/AppShell";
import { screen } from "./shell/screen";

/** Screens that are a column of forms or lists keep a reading width on a desktop (the shell reads this from the matched route). */
const READING = { measure: "reading" } as const;

/** Every screen loads on demand, so the initial bundle is the shell alone. Every screen is a route with its own URL; the browser's Back button is the only history. */
const screens: RouteObject[] = [
  { path: "/", element: screen(async () => (await import("./routes/Today")).Today) },
  { path: "/more", handle: READING, element: screen(async () => (await import("./routes/More")).More) },
  { path: "/style", element: screen(async () => (await import("./routes/StyleGuide")).StyleGuide) },
  { path: "/go", handle: READING, element: screen(async () => (await import("./routes/Go")).Go) },
  { path: "/settings", element: screen(async () => (await import("./routes/Settings")).Settings) },
  { path: "/settings/*", handle: READING, element: screen(async () => (await import("./routes/SettingsRouter")).SettingsRouter) },
  { path: "/account", handle: READING, element: screen(async () => (await import("./routes/Account")).Account) },
  { path: "/account/link", handle: READING, element: screen(async () => (await import("./routes/AccountLink")).AccountLink) },
  { path: "/pantry", element: screen(async () => (await import("./features/pantry/Pantry")).Pantry) },
  { path: "/pantry/:foodId", element: screen(async () => (await import("./features/pantry/PantryFood")).PantryFood) },
  { path: "/shopping", element: screen(async () => (await import("./features/shopping/Shopping")).Shopping) },
  { path: "/shopping/store", element: screen(async () => (await import("./features/shopping/StoreMode")).StoreMode) },
  { path: "/meals", element: screen(async () => (await import("./features/mealplan/MealPlan")).MealPlan) },
  { path: "/meals/*", element: screen(async () => (await import("./features/nutrition/NutritionRouter")).NutritionRouter) },
  { path: "/checkin", element: screen(async () => (await import("./features/checkin/Checkin")).Checkin) },
  { path: "/checkin/supplements", element: screen(async () => (await import("./features/supplements/Supplements")).Supplements) },
  { path: "/progress", element: screen(async () => (await import("./features/progress/Progress")).Progress) },
  { path: "/progress/:screen/*", element: screen(async () => (await import("./features/progress/sub-screens")).SubScreen) },
  { path: "/energy", element: screen(async () => (await import("./features/progress/Energy")).Energy) },
  { path: "/report", element: screen(async () => (await import("./features/report/Report")).Report) },
  { path: "/energy/profile", element: screen(async () => (await import("./features/progress/Profile")).Profile) },
  { path: "/import/*", handle: READING, element: screen(async () => (await import("./features/import/ImportRouter")).ImportRouter) },
  ...foodsRoutes,
  ...[...icuRoutes, ...scaleRoutes].map((route) => ({ ...route, handle: READING })),
  ...gearRoutes,
  ...weatherRoutes,
  ...workoutRoutes,
  // The race module was removed: its old address leads to the week of the training area.
  { path: "/training/race", element: <Navigate to="/training" replace /> },
  ...trainingRoutes,
  { path: "/assistant/*", element: screen(async () => (await import("./features/assistant/Assistant")).Assistant) },
  { path: "/calendar", element: screen(async () => (await import("./features/calendar/Calendar")).Calendar) },
  { path: "*", handle: READING, element: screen(async () => (await import("./routes/NotFound")).NotFound) },
];

/** The whole route table: every screen inside the shell. */
export const routes: RouteObject[] = [{ element: <AppShell screens={screens} />, children: screens }];

/**
 * The routes for the address the surrounding router holds. The router is a declarative one (`BrowserRouter`, `MemoryRouter` in the
 * tests): the data router's loaders, actions and fetchers are not used here and weighed 17 KB gzip of the first download.
 */
export function AppRoutes() {
  return useRoutes(routes);
}
