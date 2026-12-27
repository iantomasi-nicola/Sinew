import { putRecord, readHistory, removeRecord } from "@sinew/data";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataProvider } from "../../data/AppData";
import { LocaleProvider } from "../../i18n/LocaleProvider";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";
import { memoryRouter } from "../../test-support/router";
import { PaletteProvider } from "../../theme/PaletteProvider";

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const KEY = { collection: "sandbox", id: id(1) };

async function open(path: string, test: TestRuntime, locale: "it" | "en" = "it") {
  render(
    <PaletteProvider>
      <LocaleProvider initial={locale}>
        <DataProvider boot={async () => test.runtime}>{memoryRouter(path).routed}</DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
}

afterEach(() => vi.restoreAllMocks());

describe("Change history screen", () => {
  it("says plainly that nothing has changed yet", async () => {
    await open("/settings/history", await createTestRuntime());
    expect(await screen.findByText("Ancora nessuna modifica salvata")).toBeTruthy();
  });

  it("lists the records with saved versions and opens one by its URL", async () => {
    const test = await createTestRuntime();
    const ctx = test.runtime.data.ctx;
    await putRecord(ctx, KEY, { text: "first" });
    await putRecord(ctx, KEY, { text: "second" });
    await open("/settings/history", test);
    const link = await screen.findByRole("link", { name: "second" });
    expect(link.getAttribute("href")).toBe(`/settings/history/sandbox/${id(1)}`);
    expect(screen.getByText(/1 versione/)).toBeTruthy();
  });

  it("shows what changes in each version: readable field names with the value now and in that version", async () => {
    const test = await createTestRuntime();
    const ctx = test.runtime.data.ctx;
    await putRecord(ctx, KEY, { weightKg: 80.5, myCustomField: "a" });
    await putRecord(ctx, KEY, { weightKg: 79.8, myCustomField: "b" });
    await open(`/settings/history/sandbox/${id(1)}`, test);
    await screen.findByText(/Campi diversi da ora: .*peso \(kg\)/);
    expect(screen.getByText("peso (kg)")).toBeTruthy();
    expect(screen.getByText("my custom field")).toBeTruthy();
    expect(screen.getByText("ora 79.8 · in questa versione 80.5")).toBeTruthy();
  });

  it("restores a saved version with one tap, and the replaced one becomes a version in turn", async () => {
    const test = await createTestRuntime();
    const ctx = test.runtime.data.ctx;
    await putRecord(ctx, KEY, { text: "first" });
    await putRecord(ctx, KEY, { text: "second" });
    await open(`/settings/history/sandbox/${id(1)}`, test);
    await userEvent.click(await screen.findByRole("button", { name: "Ripristina" }));
    expect(await screen.findByText(/Versione ripristinata/)).toBeTruthy();
    expect((await test.runtime.data.store.get(KEY))?.data).toEqual({ text: "first" });
    expect((await readHistory(test.runtime.data.store, KEY))?.versions.map((v) => v.data)).toEqual([{ text: "second" }, { text: "first" }]);
  });

  it("brings back a deleted record and says it was deleted", async () => {
    const test = await createTestRuntime();
    const ctx = test.runtime.data.ctx;
    await putRecord(ctx, KEY, { text: "first" });
    await putRecord(ctx, KEY, { text: "second" });
    await removeRecord(ctx, KEY);
    await open(`/settings/history/sandbox/${id(1)}`, test);
    expect(await screen.findByText(/Questo dato è stato eliminato/)).toBeTruthy();
    const rows = screen.getAllByRole("button", { name: "Ripristina" });
    await userEvent.click(rows[0] as HTMLElement);
    expect(await screen.findByText(/Versione ripristinata/)).toBeTruthy();
    expect((await test.runtime.data.store.get(KEY))?.deleted).toBe(false);
    expect(within(document.body).queryByText(/Questo dato è stato eliminato/)).toBeNull();
  });

  it("a malformed address is an empty state, not a crash", async () => {
    await open("/settings/history/Bad Name/not-an-id", await createTestRuntime());
    expect(await screen.findByText("Nessuna cronologia per questo dato")).toBeTruthy();
  });

  it("speaks English too", async () => {
    await open("/settings/history", await createTestRuntime(), "en");
    expect(await screen.findByText("No saved changes yet")).toBeTruthy();
  });
});
