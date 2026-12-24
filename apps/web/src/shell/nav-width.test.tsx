import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataProvider } from "../data/AppData";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { routes } from "../routes";
import { createTestRuntime } from "../test-support/runtime";
import { PaletteProvider } from "../theme/PaletteProvider";
import { readStoredWidth } from "./nav-width";

/** A screen as wide as a desktop (or not): matchMedia answers the shell's desktop query. */
function screenWidth(desktop: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: desktop && query.includes("1100px"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

async function open(): Promise<void> {
  const router = createMemoryRouter(routes, { initialEntries: ["/"] });
  render(
    <PaletteProvider>
      <LocaleProvider initial="it">
        <DataProvider boot={async () => (await createTestRuntime()).runtime}>
          <RouterProvider router={router} />
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
}

const toggle = (): HTMLElement => screen.getByRole("button", { name: "Menu laterale con le etichette" });
const shell = (): HTMLElement => toggle().closest("[data-nav]") as HTMLElement;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("side menu width", () => {
  it("starts expanded on a desktop and compact on a tablet when the person has not chosen", async () => {
    screenWidth(true);
    await open();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(shell().dataset["nav"]).toBe("expanded");
  });

  it("starts compact on a tablet", async () => {
    screenWidth(false);
    await open();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(shell().dataset["nav"]).toBe("compact");
  });

  it("switches from the keyboard, says its state, controls the menu, and keeps the choice on the device", async () => {
    screenWidth(true);
    await open();
    expect(toggle().getAttribute("aria-controls")).toBe("nav-destinations");
    expect(document.getElementById("nav-destinations")?.tagName).toBe("UL");
    toggle().focus();
    await userEvent.keyboard("{Enter}");
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(shell().dataset["nav"]).toBe("compact");
    expect(readStoredWidth()).toBe("compact");
    await userEvent.keyboard(" ");
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(readStoredWidth()).toBe("expanded");
  });

  it("a stored choice wins over the default of the screen", async () => {
    localStorage.setItem("sinew.nav", "compact");
    screenWidth(true);
    await open();
    expect(shell().dataset["nav"]).toBe("compact");
  });

  it("keeps working when storage is blocked: the choice applies, it is just not kept", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    screenWidth(false);
    await open();
    await userEvent.click(toggle());
    expect(shell().dataset["nav"]).toBe("expanded");
  });

  it("every destination keeps its name in compact mode, for assistive technology and as a tooltip", async () => {
    screenWidth(false);
    await open();
    const nav = screen.getByRole("navigation", { name: "Navigazione principale" });
    const links = [...nav.querySelectorAll(":scope > ul > li > a")];
    expect(links.map((a) => a.getAttribute("title"))).toEqual(["Oggi", "Cibo", "Spesa", "Corpo", "Allenati"]);
    expect(links.map((a) => a.textContent)).toEqual(["Oggi", "Cibo", "Spesa", "Corpo", "Allenati"]);
  });
});
