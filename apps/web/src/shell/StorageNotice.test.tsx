import { createMemoryStore, formatHlc, StorageFullError, type StoredRecord } from "@sinew/data";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataProvider } from "../data/AppData";
import { BACKUP_STATE_KEY } from "../data/backup-state";
import { storageAlert } from "../data/storage-alert";
import type { AppRuntime } from "../data/types";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { routes } from "../routes";
import { createTestRuntime } from "../test-support/runtime";
import { PaletteProvider } from "../theme/PaletteProvider";

const record = (n: number): StoredRecord => ({ collection: "sandbox", id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, data: { n }, hlc: formatHlc({ wall: 1_700_000_000_000 + n, counter: 0, node: "aaaa" }), deleted: false });

/** A store that refuses every write for lack of space while `full` is true, like a browser whose quota is used up. */
function quotaStore() {
  const inner = createMemoryStore();
  const state = { full: false };
  const refuse = (): never => {
    throw new StorageFullError(new Error("QuotaExceededError"));
  };
  const store = {
    ...inner,
    write: async (records: readonly StoredRecord[]) => (state.full ? refuse() : inner.write(records)),
    setSecret: async (name: string, value: string) => (state.full ? refuse() : inner.setSecret(name, value)),
  };
  return { store, state };
}

/** The alert block of the notice (the error panel has no accessible name, so it is found by its words). */
async function noticeBox() {
  const text = await screen.findByText(/questa modifica NON è stata salvata/);
  return within(text.closest<HTMLElement>("[role=alert]") as HTMLElement);
}

async function open(runtime: AppRuntime, locale: "it" | "en" = "it") {
  render(
    <PaletteProvider>
      <LocaleProvider initial={locale}>
        <DataProvider boot={async () => runtime}>
          <RouterProvider router={createMemoryRouter(routes, { initialEntries: ["/settings"] })} />
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
}

afterEach(() => {
  storageAlert.clear();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("the «device out of space» notice", () => {
  it("stays hidden while writes work", async () => {
    const { store } = quotaStore();
    await open((await createTestRuntime({ store })).runtime);
    expect(screen.queryByRole("alert", { name: /spazio/i })).toBeNull();
    expect(screen.queryByText(/NON è stata salvata/)).toBeNull();
  });

  it("appears on any screen when a write is refused, says the change was not saved, and offers the three ways out", async () => {
    const { store, state } = quotaStore();
    const test = await createTestRuntime({ store });
    await open(test.runtime);
    state.full = true;
    await expect(test.runtime.data.store.write([record(1)])).rejects.toThrow(StorageFullError);
    expect(await screen.findByText(/questa modifica NON è stata salvata/)).toBeTruthy();
    const notice = await noticeBox();
    for (const name of ["Esporta backup", "Libera spazio", "Riprova"]) expect(notice.getByRole("button", { name })).toBeTruthy();
  });

  it("speaks English when the language is English", async () => {
    const { store, state } = quotaStore();
    const test = await createTestRuntime({ store });
    await open(test.runtime, "en");
    state.full = true;
    await expect(test.runtime.data.store.write([record(1)])).rejects.toThrow();
    expect(await screen.findByText(/this change was NOT saved/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("«Riprova» keeps the notice while there is no room and removes it as soon as a write goes through", async () => {
    const { store, state } = quotaStore();
    const test = await createTestRuntime({ store });
    await open(test.runtime);
    state.full = true;
    await expect(test.runtime.data.store.write([record(1)])).rejects.toThrow();
    await userEvent.click(await screen.findByRole("button", { name: "Riprova" }));
    expect(await screen.findByText(/Lo spazio non basta ancora/)).toBeTruthy();
    state.full = false;
    await userEvent.click(screen.getByRole("button", { name: "Riprova" }));
    await vi.waitFor(() => expect(screen.queryByText(/NON è stata salvata/)).toBeNull());
  });

  it("«Esporta backup» works with the disk full (it only reads), downloads the file and records the moment", async () => {
    const { store, state } = quotaStore();
    const test = await createTestRuntime({ store });
    await open(test.runtime);
    state.full = true;
    await expect(test.runtime.data.store.write([record(1)])).rejects.toThrow();
    const create = vi.fn(() => "blob:test");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() }));
    await userEvent.click((await noticeBox()).getByRole("button", { name: "Esporta backup" }));
    expect(await screen.findByText(/Backup scaricato/)).toBeTruthy();
    expect(create).toHaveBeenCalledOnce();
    expect(JSON.parse(localStorage.getItem(BACKUP_STATE_KEY) ?? "{}").lastBackupAt).toBeTypeOf("number");
  });

  it("«Libera spazio» says plainly when there is nothing it may delete", async () => {
    const { store, state } = quotaStore();
    const test = await createTestRuntime({ store });
    await open(test.runtime);
    state.full = true;
    await expect(test.runtime.data.store.write([record(1)])).rejects.toThrow();
    await userEvent.click(await screen.findByRole("button", { name: "Libera spazio" }));
    expect(await screen.findByText(/Niente da liberare/)).toBeTruthy();
  });
});
