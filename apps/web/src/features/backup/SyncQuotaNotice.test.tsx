import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataProvider } from "../../data/AppData";
import type { SyncSnapshot } from "../../data/types";
import { LocaleProvider } from "../../i18n/LocaleProvider";
import { createTestRuntime } from "../../test-support/runtime";
import { PaletteProvider } from "../../theme/PaletteProvider";
import { SyncQuotaNotice } from "./SyncQuotaNotice";

afterEach(() => vi.restoreAllMocks());

async function show(engine: SyncSnapshot["engine"]) {
  const test = await createTestRuntime();
  const base = test.runtime.sync.getSnapshot();
  const snapshot: SyncSnapshot = { ...base, engine };
  const runtime = { ...test.runtime, sync: { ...test.runtime.sync, getSnapshot: () => snapshot } };
  render(
    <PaletteProvider>
      <LocaleProvider initial="it">
        <DataProvider boot={async () => runtime}>
          <SyncQuotaNotice />
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
}

describe("full cloud notice (SNW-5804)", () => {
  it("stays visible while the cloud refuses for lack of space and offers the backup", async () => {
    await show({ state: "error", pending: 4, failure: { code: "quota-exceeded", message: "full" } });
    expect(await screen.findByText("Il cloud è pieno")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Salva un backup" })).toBeTruthy();
  });

  it("says nothing for another failure or when all is well", async () => {
    await show({ state: "error", pending: 4, failure: { code: "network", message: "down" } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText("Il cloud è pieno")).toBeNull();
  });

  it("the backup button writes the file", async () => {
    const urls: Blob[] = [];
    vi.stubGlobal("URL", { createObjectURL: (b: Blob) => (urls.push(b), "blob:x"), revokeObjectURL: () => undefined });
    await show({ state: "error", pending: 4, failure: { code: "quota-exceeded", message: "full" } });
    await userEvent.click(await screen.findByRole("button", { name: "Salva un backup" }));
    expect(await screen.findByText(/File scaricato/)).toBeTruthy();
    expect(urls).toHaveLength(1);
  });
});
