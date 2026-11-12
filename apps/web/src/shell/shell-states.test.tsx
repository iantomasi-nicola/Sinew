import { render, screen, within } from "@testing-library/react";
import { RouterProvider, createMemoryRouter, type RouteObject } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { DataProvider } from "../data/AppData";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { routes } from "../routes";
import { AppShell } from "./AppShell";
import { createTestRuntime } from "../test-support/runtime";
import { PaletteProvider } from "../theme/PaletteProvider";

function open(table: RouteObject[], path: string) {
  const router = createMemoryRouter(table, { initialEntries: [path] });
  render(
    <PaletteProvider>
      <LocaleProvider initial="it">
        <DataProvider boot={async () => (await createTestRuntime()).runtime}>
          <RouterProvider router={router} />
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
}

describe("shell states", () => {
  it("an unknown address says what happened in words and offers the way back, inside the shell", async () => {
    open(routes, "/no-such-page");
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Pagina non trovata");
    expect(screen.getByText(/Questo indirizzo non esiste/)).toBeTruthy();
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Torna a Oggi" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("navigation", { name: "Navigazione principale" })).toBeTruthy();
  });

  it("a screen that cannot open shows a message with Retry and Back, not the router's raw error page", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken: RouteObject[] = [
      { element: <AppShell />, children: [{ lazy: () => import("../routes/RouteError"), children: [{ path: "/broken", lazy: () => Promise.reject(new Error("Failed to fetch dynamically imported module")) }] }] },
    ];
    open(broken, "/broken");
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Non riesco ad aprire questa schermata");
    expect(screen.getByRole("button", { name: "Riprova" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Torna a Oggi" })).toBeTruthy();
    expect(screen.queryByText(/Unexpected Application Error/)).toBeNull();
    expect(screen.getByRole("navigation", { name: "Navigazione principale" })).toBeTruthy();
    quiet.mockRestore();
  });

  it("lists and forms keep a reading width, the dashboards keep the wide one", async () => {
    open(routes, "/account");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByRole("main").firstElementChild?.getAttribute("data-measure")).toBe("reading");
  });

  it("Settings is wide (two columns), not a reading column", async () => {
    open(routes, "/settings");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByRole("main").firstElementChild?.getAttribute("data-measure")).toBe("wide");
  });
});
