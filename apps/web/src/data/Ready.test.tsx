import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { DataProvider } from "./AppData";
import { WithRuntime } from "./Ready";

const failing = (cause: unknown) => () => Promise.reject(cause);
const storeError = (code: string) => Object.assign(new Error("store"), { name: "StoreOpenError", code });

function show(boot: () => Promise<never>) {
  render(
    <LocaleProvider>
      <DataProvider boot={boot}>
        <WithRuntime>{() => <p>ready</p>}</WithRuntime>
      </DataProvider>
    </LocaleProvider>,
  );
}

describe("a data layer that did not open", () => {
  it("a database newer than the app says the data is safe and asks to update, instead of the generic message", async () => {
    show(failing(storeError("newer-than-code")));
    expect((await screen.findByRole("alert")).textContent).toMatch(/newer version/i);
    expect(screen.getByRole("alert").textContent).toMatch(/neither changes nor shows/i);
    expect(screen.getByRole("button", { name: /reload/i })).toBeDefined();
  });

  it("another tab that blocks the upgrade asks to close the other tabs", async () => {
    show(failing(storeError("blocked")));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Close the other Sinew tabs/i);
  });

  it("any other failure keeps the generic message", async () => {
    show(failing(new Error("boom")));
    expect((await screen.findByRole("alert")).textContent).toMatch(/local archive did not start/);
  });
});
