import type { RouteObject } from "react-router";
import { AppShell } from "./shell/AppShell";
import { Go } from "./routes/Go";
import { NotFound } from "./routes/NotFound";
import { Settings } from "./routes/Settings";
import { StyleGuide } from "./routes/StyleGuide";
import { Today } from "./routes/Today";

/** Every screen is a route with its own URL; the browser's Back button is the only history. */
export const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      { path: "/", element: <Today /> },
      { path: "/style", element: <StyleGuide /> },
      { path: "/go", element: <Go /> },
      { path: "/settings", element: <Settings /> },
      { path: "*", element: <NotFound /> },
    ],
  },
];
