import type { RouteObject } from "react-router";
import { screen } from "../../shell/screen";

/** Gear: one lazy entry; the screens inside have their own URLs (`GearRouter`). */
export const gearRoutes: RouteObject[] = [{ path: "/gear/*", element: screen(async () => (await import("./GearRouter")).GearRouter) }];
