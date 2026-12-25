import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ErrorState } from "@sinew/ui";
import { type RouteObject } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { DataProvider } from "../data/AppData";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { routes } from "../routes";
import { AppShell } from "./AppShell";
import { screen as lazyScreen } from "./screen";
import { createTestRuntime } from "../test-support/runtime";
import { PaletteProvider } from "../theme/PaletteProvider";
import { memoryRouter } from "../test-support/router";

function open(table: RouteObject[], path: string) {
  const { router, routed } = memoryRouter(path, table);
  render(
    <PaletteProvider>
      <LocaleProvider initial="it">
        <DataProvider boot={async () => (await createTestRuntime()).runtime}>
          {routed}
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
  return router;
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
    const screens: RouteObject[] = [{ path: "/broken", element: lazyScreen(() => Promise.reject(new Error("Failed to fetch dynamically imported module"))) }];
    const broken: RouteObject[] = [{ element: <AppShell screens={screens} />, children: screens }];
    open(broken, "/broken");
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Non riesco ad aprire questa schermata");
    expect(screen.getByRole("button", { name: "Riprova" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Torna a Oggi" })).toBeTruthy();
    expect(screen.queryByText(/Unexpected Application Error/)).toBeNull();
    expect(screen.getByRole("navigation", { name: "Navigazione principale" })).toBeTruthy();
    quiet.mockRestore();
  });

  it("a screen whose download failed is downloaded again when the person comes back to it", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let online = false;
    const screens: RouteObject[] = [
      { path: "/", element: <h1>Home</h1> },
      { path: "/flaky", element: lazyScreen(async () => { if (!online) throw new Error("Failed to fetch dynamically imported module"); return () => <h1>Arrived</h1>; }) },
    ];
    const router = open([{ element: <AppShell screens={screens} />, children: screens }], "/flaky");
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Non riesco ad aprire questa schermata");
    online = true;
    await router.navigate("/");
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Home");
    await router.navigate("/flaky");
    expect(await screen.findByRole("heading", { level: 1, name: "Arrived" })).toBeTruthy();
    quiet.mockRestore();
  });

  it("a failed read offers Retry, and Retry reads again without leaving the screen", async () => {
    let attempts = 0;
    function Reads() {
      attempts += 1;
      return attempts === 1 ? <ErrorState retry title="Cannot read">Body</ErrorState> : <h1>Read</h1>;
    }
    const screens: RouteObject[] = [{ path: "/reads", element: <Reads /> }];
    open([{ element: <AppShell screens={screens} />, children: screens }], "/reads");
    await userEvent.click(await screen.findByRole("button", { name: "Riprova" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Read" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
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
