import type { RouteObject } from "react-router";
import { screen } from "../../shell/screen";

/** The scale screen is its own chunk, so the first download carries only this route entry. */
export const scaleRoutes: RouteObject[] = [{ path: "/settings/scale", element: screen(async () => (await import("./Scale")).Scale) }];
