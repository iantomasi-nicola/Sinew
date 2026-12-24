import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { RouterProvider, createMemoryRouter } from "react-router";
import { PALETTE_IDS } from "@sinew/tokens/palettes";
import { describe, expect, it, vi } from "vitest";
import { DataProvider } from "./data/AppData";
import { LocaleProvider } from "./i18n/LocaleProvider";
import { routes } from "./routes";
import { SHOWN_ROLES } from "./routes/StyleGuide";
import { createTestRuntime } from "./test-support/runtime";
import { PaletteProvider } from "./theme/PaletteProvider";

/** The screens run over the real data layer on a memory store and a fake cloud: nothing reaches IndexedDB or the network. */
const boot = async () => (await createTestRuntime()).runtime;

async function renderAt(path: string, locale: "it" | "en" = "it") {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <PaletteProvider>
      <LocaleProvider initial={locale}>
        <DataProvider boot={boot}>
          <RouterProvider router={router} />
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
  // Screens load on demand: wait until the first one has rendered.
  await screen.findByRole("heading", { level: 1 });
  return router;
}

describe("navigation", () => {
  it("five destinations reach every area, and the current one is marked", async () => {
    await renderAt("/");
    const nav = screen.getByRole("navigation", { name: "Navigazione principale" });
    const destinations = [...nav.querySelectorAll(":scope > ul > li > a")];
    expect(destinations.map((a) => a.getAttribute("href"))).toEqual(["/", "/meals", "/shopping", "/checkin", "/training"]);
    expect(destinations.map((a) => a.textContent)).toEqual(["Oggi", "Cibo", "Spesa", "Corpo", "Allenati"]);
    expect(nav.querySelector('a[aria-current="page"]')?.getAttribute("href")).toBe("/");
    // «More» is not a daily destination: it opens from the top bar, and the bar then marks no destination.
    expect(within(nav).queryByRole("link", { name: "Altro" })).toBeNull();
    const more = within(screen.getByRole("banner")).getByRole("link", { name: "Altro" });
    await userEvent.click(more);
    expect((await screen.findByRole("heading", { level: 1, name: "Altro" })).textContent).toBe("Altro");
    expect(more.getAttribute("aria-current")).toBe("page");
    expect(nav.querySelector('a[aria-current="page"]')).toBeNull();
    // The index of «More» reaches the screens that are not daily ones.
    await userEvent.click(within(screen.getByRole("main")).getByRole("link", { name: "Impostazioni" }));
    expect((await screen.findByRole("heading", { level: 1, name: "Impostazioni" })).textContent).toBe("Impostazioni");
    expect(more.getAttribute("aria-current")).toBe("page");
  });

  it("the pages of a destination are tabs on top, marked like the destination", async () => {
    await renderAt("/progress");
    const tabs = screen.getByRole("navigation", { name: "Pagine della sezione" });
    expect(within(tabs).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/checkin", "/progress", "/energy", "/report"]);
    expect(tabs.querySelector('a[aria-current="page"]')?.getAttribute("href")).toBe("/progress");
    const nav = screen.getByRole("navigation", { name: "Navigazione principale" });
    expect(nav.querySelector(':scope > ul > li > a[aria-current="page"]')?.getAttribute("href")).toBe("/checkin");
  });

  it("Allenati has one row of tabs and the most specific page is the marked one, not the area's first page", async () => {
    await renderAt("/training/log");
    const tabs = screen.getByRole("navigation", { name: "Pagine della sezione" });
    expect(within(tabs).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/training", "/workout", "/calendar", "/training/log", "/training/records", "/training/race"]);
    expect([...tabs.querySelectorAll('a[aria-current="page"]')].map((a) => a.getAttribute("href"))).toEqual(["/training/log"]);
    const nav = screen.getByRole("navigation", { name: "Navigazione principale" });
    expect(nav.querySelector(':scope > ul > li > a[aria-current="page"]')?.getAttribute("href")).toBe("/training");
  });

  it("Back is the router's own history, not a simulated one", async () => {
    const router = await renderAt("/");
    await userEvent.click(within(screen.getByRole("navigation", { name: "Navigazione principale" })).getByRole("link", { name: "Spesa" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/shopping"));
    await router.navigate(-1);
    expect(router.state.location.pathname).toBe("/");
  });

  it("an unknown URL shows the not-found screen inside the shell", async () => {
    await renderAt("/boh");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Pagina non trovata");
    expect(screen.getByRole("navigation")).toBeTruthy();
  });

  it("offers a skip link to the main content", async () => {
    await renderAt("/");
    expect(screen.getByRole("link", { name: "Vai al contenuto" }).getAttribute("href")).toBe("#main");
  });
});

describe("language", () => {
  it("switching applies at once, is saved, and sets the document language", async () => {
    await renderAt("/settings");
    await userEvent.click(screen.getByRole("radio", { name: "English" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Settings");
    expect(localStorage.getItem("sinew.locale")).toBe("en");
    expect(document.documentElement.lang).toBe("en");
    expect((screen.getByRole("radio", { name: "English" }) as HTMLInputElement).checked).toBe(true);
  });

  it("starts from the saved choice", async () => {
    localStorage.setItem("sinew.locale", "en");
    const router = createMemoryRouter(routes, { initialEntries: ["/"] });
    render(
      <PaletteProvider>
        <LocaleProvider>
          <DataProvider boot={boot}>
            <RouterProvider router={router} />
          </DataProvider>
        </LocaleProvider>
      </PaletteProvider>,
    );
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Today");
  });
});

describe("search and go", () => {
  it("Ctrl+K opens it from anywhere and Esc returns with the real history", async () => {
    const router = await renderAt("/style");
    await userEvent.keyboard("{Control>}k{/Control}");
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/go"));
    await vi.waitFor(() => expect(document.activeElement?.getAttribute("role")).toBe("combobox"));
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/style"));
  });

  it("filters, moves with the arrows and runs the highlighted command with Enter", async () => {
    const router = await renderAt("/go");
    await userEvent.type(screen.getByRole("combobox"), "impost");
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Impostazioni"]);
    await userEvent.keyboard("{Enter}");
    expect(router.state.location.pathname).toBe("/settings");
  });

  it("switching the palette from the keyboard applies it and goes back", async () => {
    const router = await renderAt("/style");
    await router.navigate("/go");
    await userEvent.type(await screen.findByRole("combobox"), "minimal");
    await userEvent.keyboard("{Enter}");
    expect(document.documentElement.dataset["palette"]).toBe("minimal");
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/style"));
  });

  it("says so when nothing matches", async () => {
    await renderAt("/go");
    await userEvent.type(screen.getByRole("combobox"), "zzzz");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText("Nessun risultato")).toBeTruthy();
  });
});

describe("palette", () => {
  it("switching applies to the document at once and is saved", async () => {
    await renderAt("/settings");
    await userEvent.click(screen.getByRole("radio", { name: "Minimal" }));
    expect(document.documentElement.dataset["palette"]).toBe("minimal");
    expect(localStorage.getItem("sinew.palette")).toBe("minimal");
    expect((screen.getByRole("radio", { name: "Minimal" }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole("radio", { name: "Accattivante" }));
    expect(document.documentElement.dataset["palette"]).toBe("vivid");
  });

  it("ignores a corrupted saved value and falls back to the default", async () => {
    localStorage.setItem("sinew.palette", "neon");
    await renderAt("/settings");
    expect((screen.getByRole("radio", { name: "Foresta" }) as HTMLInputElement).checked).toBe(true);
  });

  it("every palette in the app exists in the generated css", async () => {
    const css = readFileSync(resolve(process.cwd(), "../../packages/tokens/tokens.css"), "utf8");
    for (const id of PALETTE_IDS) expect(css).toContain(`:root[data-palette="${id}"]`);
  });
});

describe("static colours", () => {
  it("theme-color and manifest colours match the default palette surface", async () => {
    const css = readFileSync(resolve(process.cwd(), "../../packages/tokens/tokens.css"), "utf8");
    const surface = /--color-surface: (#[0-9a-f]{6});/.exec(css)?.[1];
    expect(surface).toBeDefined();
    const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
    const config = readFileSync(resolve(process.cwd(), "vite.config.ts"), "utf8");
    expect(html.toLowerCase()).toContain(`content="${surface}"`);
    expect(config.toLowerCase().match(new RegExp(`"${surface}"`, "g"))).toHaveLength(2);
  });
});

describe("style guide", () => {
  it("keeps its sections collapsed until opened", async () => {
    await renderAt("/style");
    const sections = document.querySelectorAll("details");
    expect(sections.length).toBeGreaterThanOrEqual(8);
    for (const d of sections) expect(d.open).toBe(false);
  });

  it("only shows colour roles that exist in the generated tokens", async () => {
    const css = readFileSync(resolve(process.cwd(), "../../packages/tokens/tokens.css"), "utf8");
    for (const role of SHOWN_ROLES) expect(css, role).toContain(`--color-${role}:`);
  });
});

describe("layout", () => {
  it("shell breakpoints match the design tokens", async () => {
    const css = readFileSync(resolve(process.cwd(), "src/shell/AppShell.module.css"), "utf8");
    const widths = [...css.matchAll(/@media \(min-width: (\d+)px\)/g)].map((m) => Number(m[1]));
    expect(widths).toEqual([600, 1100]);
  });
});
