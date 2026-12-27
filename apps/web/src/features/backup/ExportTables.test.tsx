import { putRecord } from "@sinew/data";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataProvider } from "../../data/AppData";
import { LocaleProvider } from "../../i18n/LocaleProvider";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";
import { memoryRouter } from "../../test-support/router";
import { PaletteProvider } from "../../theme/PaletteProvider";

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

async function open(test: TestRuntime, locale: "it" | "en" = "it") {
  render(
    <PaletteProvider>
      <LocaleProvider initial={locale}>
        <DataProvider boot={async () => test.runtime}>{memoryRouter("/settings/export").routed}</DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
}

afterEach(() => vi.restoreAllMocks());

describe("Export to tables screen", () => {
  it("says plainly that there is nothing to export yet", async () => {
    await open(await createTestRuntime());
    expect(await screen.findByText("Non c'è ancora niente da esportare")).toBeTruthy();
  });

  it("shows what each file holds before saving, and a record the domain refuses is listed, not dropped silently", async () => {
    const test = await createTestRuntime();
    // Written straight to the store: the app itself would refuse it, a file from an older version or another device would not.
    await test.runtime.data.store.write([{ collection: "weigh_ins", id: id(1), data: { id: id(1), day: "2026-01-02", weightKg: 0, source: "manual" }, hlc: test.runtime.data.ctx.clock.tick(), deleted: false }]);
    await open(test);
    expect(await screen.findByText(/Righe non esportate \(1\)/)).toBeTruthy();
  });

  it("downloads a table as CSV with the Italian separators and never writes secrets", async () => {
    const test = await createTestRuntime();
    const urls: Blob[] = [];
    vi.stubGlobal("URL", { createObjectURL: (b: Blob) => (urls.push(b), "blob:x"), revokeObjectURL: () => undefined });
    await putRecord(test.runtime.data.ctx, { collection: "weigh_ins", id: id(2) }, { id: id(2), day: "2026-01-02", weightKg: 80.5, source: "manual" });
    await open(test);
    const button = await screen.findByRole("button", { name: /Scarica weigh ins/ });
    await userEvent.click(button);
    expect(urls).toHaveLength(1);
    const text = await (urls[0] as Blob).text();
    expect(text).toContain(";");
    expect(text).not.toMatch(/secret|apiKey|bind/i);
  });
});
