import { act } from "@testing-library/react";
import type { JSX } from "react";
import { UNSAFE_createMemoryHistory, unstable_HistoryRouter as HistoryRouter, useRoutes, type Location, type NavigationType, type RouteObject, type To } from "react-router";
import { routes } from "../routes";

export interface TestRouter {
  /** The address as the browser would show it, and how it was reached. */
  readonly state: { readonly location: Location; readonly historyAction: NavigationType };
  /** Move as the browser does: to an address, or back and forward by steps. */
  readonly navigate: (to: To | number) => Promise<void>;
}

/** The app's routes over a history kept in memory: the element to render, and a handle to read the address and move it from the test. */
export function memoryRouter(start: string | Partial<Location>, table: RouteObject[] = routes): { readonly router: TestRouter; readonly routed: JSX.Element } {
  const history = UNSAFE_createMemoryHistory({ initialEntries: [start], v5Compat: true });
  const Screens = () => useRoutes(table);
  return {
    router: {
      get state() {
        return { location: history.location, historyAction: history.action };
      },
      navigate: (to) => act(async () => (typeof to === "number" ? history.go(to) : history.push(to))),
    },
    routed: (
      <HistoryRouter history={history}>
        <Screens />
      </HistoryRouter>
    ),
  };
}
