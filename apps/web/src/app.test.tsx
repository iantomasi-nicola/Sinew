import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { RouterProvider, createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { LocaleProvider } from "./i18n/LocaleProvider";
import { routes } from "./routes";
import { SHOWN_ROLES } from "./routes/StyleGuide";

function renderAt(path: string, locale: "it" | "en" = "it") {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <LocaleProvider initial={locale}>
      <RouterProvider router={router} />
    </LocaleProvider>,
  );
  return router;
}

describe("navigation", () => {
  it("every screen is a route and the current one is marked", async () => {
    renderAt("/");
    const nav = screen.getByRole("navigation", { name: "Navigazione principale" });
    const links = nav.querySelectorAll("a");
    expect([...links].map((a) => a.getAttribute("href"))).toEqual(["/", "/style", "/settings"]);
    expect(nav.querySelector('a[aria-current="page"]')?.getAttribute("href")).toBe("/");
    await userEvent.click(screen.getByRole("link", { name: "Impostazioni" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Impostazioni");
    expect(nav.querySelector('a[aria-current="page"]')?.getAttribute("href")).toBe("/settings");
  });

  it("Back is the router's own history, not a simulated one", async () => {
    const router = renderAt("/");
    await userEvent.click(screen.getByRole("link", { name: "Stile" }));
    expect(router.state.location.pathname).toBe("/style");
    await router.navigate(-1);
    expect(router.state.location.pathname).toBe("/");
  });

  it("an unknown URL shows the not-found screen inside the shell", () => {
    renderAt("/boh");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Pagina non trovata");
    expect(screen.getByRole("navigation")).toBeTruthy();
  });

  it("offers a skip link to the main content", () => {
    renderAt("/");
    expect(screen.getByRole("link", { name: "Vai al contenuto" }).getAttribute("href")).toBe("#main");
  });
});

describe("language", () => {
  it("switching applies at once, is saved, and sets the document language", async () => {
    renderAt("/settings");
    await userEvent.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Settings");
    expect(localStorage.getItem("sinew.locale")).toBe("en");
    expect(document.documentElement.lang).toBe("en");
    expect(screen.getByRole("button", { name: "English" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("starts from the saved choice", () => {
    localStorage.setItem("sinew.locale", "en");
    const router = createMemoryRouter(routes, { initialEntries: ["/"] });
    render(
      <LocaleProvider>
        <RouterProvider router={router} />
      </LocaleProvider>,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Today");
  });
});

describe("style guide", () => {
  it("keeps its sections collapsed until opened", () => {
    renderAt("/style");
    const sections = document.querySelectorAll("details");
    expect(sections.length).toBeGreaterThanOrEqual(8);
    for (const d of sections) expect(d.open).toBe(false);
  });

  it("only shows colour roles that exist in the generated tokens", () => {
    const css = readFileSync(resolve(process.cwd(), "../../packages/tokens/tokens.css"), "utf8");
    for (const role of SHOWN_ROLES) expect(css, role).toContain(`--color-${role}:`);
  });
});

describe("layout", () => {
  it("shell breakpoints match the design tokens", () => {
    const css = readFileSync(resolve(process.cwd(), "src/shell/AppShell.module.css"), "utf8");
    const widths = [...css.matchAll(/@media \(min-width: (\d+)px\)/g)].map((m) => Number(m[1]));
    expect(widths).toEqual([600, 1100]);
  });
});
