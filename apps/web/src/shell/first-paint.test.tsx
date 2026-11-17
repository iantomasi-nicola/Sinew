import { render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { routes } from "../routes";

// The first screen's chunk never arrives: what the person sees in the meantime is what the first paint shows.
vi.mock("../routes/Today", () => new Promise(() => undefined));

describe("first paint", () => {
  it("paints the shell (brand, navigation, main area) while the first screen is still downloading", async () => {
    const router = createMemoryRouter(routes, { initialEntries: ["/"] });
    render(
      <LocaleProvider initial="it">
        <RouterProvider router={router} />
      </LocaleProvider>,
    );
    expect(await screen.findByRole("navigation", { name: "Navigazione principale" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sinew" })).toBeTruthy();
    expect(screen.getByRole("main").getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });
});
