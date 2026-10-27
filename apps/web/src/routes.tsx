import type { RouteObject } from "react-router";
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
      { path: "*", element: <NotFound /> },
    ],
  },
];
