import type { RouteObject } from "react-router";
import { screen } from "../../shell/screen";

/** Gear: one route per screen, each its own chunk. */
export const gearRoutes: RouteObject[] = [
  { path: "/gear", element: screen(async () => (await import("./Gear")).Gear) },
  { path: "/gear/new", element: screen(async () => (await import("./GearForm")).GearForm) },
  { path: "/gear/assign", element: screen(async () => (await import("./Assign")).Assign) },
  { path: "/gear/:id", element: screen(async () => (await import("./GearForm")).GearForm) },
];
