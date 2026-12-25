import type { RouteObject } from "react-router";
import { screen } from "../../shell/screen";

/** Weather: one route per screen, each its own chunk. */
export const weatherRoutes: RouteObject[] = [
  { path: "/weather", element: screen(async () => (await import("./Weather")).Weather) },
  { path: "/weather/place", element: screen(async () => (await import("./WeatherPlace")).WeatherPlace) },
];
