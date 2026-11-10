import type { RouteObject } from "react-router";

/** The scale screen is its own chunk, so the first download carries only this route entry. */
export const scaleRoutes: RouteObject[] = [{ path: "/settings/scale", lazy: async () => ({ Component: (await import("./Scale")).Scale }) }];
