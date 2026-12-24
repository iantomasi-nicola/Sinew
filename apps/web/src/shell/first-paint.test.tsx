import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { memoryRouter } from "../test-support/router";

// The first screen's chunk never arrives: what the person sees in the meantime is what the first paint shows.
vi.mock("../routes/Today", () => new Promise(() => undefined));

describe("first paint", () => {
  it("paints the shell (brand, navigation, main area) while the first screen is still downloading", async () => {
    const { routed } = memoryRouter("/");
    render(
      <LocaleProvider initial="it">
        {routed}
      </LocaleProvider>,
    );
    expect(await screen.findByRole("navigation", { name: "Navigazione principale" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sinew" })).toBeTruthy();
    expect(screen.getByRole("main").getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });
});
