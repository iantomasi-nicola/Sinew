import type { RouteObject } from "react-router";
import { screen } from "../../shell/screen";

/** Weather: one lazy entry; the screens inside have their own URLs (`WeatherRouter`). */
export const weatherRoutes: RouteObject[] = [{ path: "/weather/*", element: screen(async () => (await import("./WeatherRouter")).WeatherRouter) }];
