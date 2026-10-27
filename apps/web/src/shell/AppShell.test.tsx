import { render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { DataProvider } from "../data/AppData";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { routes } from "../routes";
import { createTestRuntime } from "../test-support/runtime";
import { PaletteProvider } from "../theme/PaletteProvider";

// The indicator's chunk cannot be fetched (the network dropped just then).
vi.mock("./SyncIndicator", () => {
  throw new Error("Unable to preload CSS");
});

describe("shell without its indicator", () => {
  it("keeps working: the screen renders and no error screen appears", async () => {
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
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Oggi");
    // Give the failed import time to settle; the page must still be the app, not an error screen.
    await vi.waitFor(() => expect(screen.queryByText(/Unexpected Application Error/)).toBeNull());
    expect(screen.getByRole("navigation", { name: "Navigazione principale" })).toBeTruthy();
  });
});
