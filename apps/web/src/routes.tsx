import type { RouteObject } from "react-router";
import { foodsRoutes } from "./features/foods/routes";
import { AppShell } from "./shell/AppShell";
import { NotFound } from "./routes/NotFound";
import { Today } from "./routes/Today";

/** Screens other than Today load on demand, so the initial bundle stays small. Every screen is a route with its own URL; the browser's Back button is the only history. */
export const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      { path: "/", element: <Today /> },
      { path: "/style", lazy: async () => ({ Component: (await import("./routes/StyleGuide")).StyleGuide }) },
      { path: "/go", lazy: async () => ({ Component: (await import("./routes/Go")).Go }) },
      { path: "/settings", lazy: async () => ({ Component: (await import("./routes/Settings")).Settings }) },
      { path: "/settings/restore", lazy: async () => ({ Component: (await import("./routes/Restore")).Restore }) },
      { path: "/account", lazy: async () => ({ Component: (await import("./routes/Account")).Account }) },
      { path: "/account/link", lazy: async () => ({ Component: (await import("./routes/AccountLink")).AccountLink }) },
      ...foodsRoutes,
      { path: "*", element: <NotFound /> },
    ],
  },
];
