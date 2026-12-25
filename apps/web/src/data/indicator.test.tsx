import { putRecord } from "@sinew/data";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { SyncIndicator } from "../shell/SyncIndicator";
import { FakeCloud } from "../test-support/fake-cloud";
import { createTestRuntime, type TestRuntime } from "../test-support/runtime";
import type { AppDataState } from "./AppData";
import { DataProvider } from "./AppData";
import { indicatorKind } from "./indicator";
import type { AppRuntime, SyncSnapshot } from "./types";

const base: SyncSnapshot = { configured: true, auth: "signed-in", email: "a@example.test", link: "synced", preview: null, engine: null, lastSyncedAt: null, busy: false, applied: null };
const ready = (durable = true): AppDataState => ({ phase: "ready", runtime: { durable } as AppRuntime });
const idle = (pending: number, lastSyncedAt: number | null): SyncSnapshot["engine"] => ({ state: "idle", pending, lastSyncedAt });

describe("indicatorKind", () => {
  it.each<[string, AppDataState, SyncSnapshot | null, string]>([
    ["data still opening", { phase: "loading" }, null, "loading"],
    ["data that did not open", { phase: "failed", message: "boom", code: "unknown" }, null, "failed"],
    ["no cloud in this build", ready(), { ...base, configured: false, auth: "signed-out", link: null }, "local"],
    ["signed out", ready(), { ...base, auth: "signed-out", link: null }, "local"],
    ["checking the saved session", ready(), { ...base, auth: "checking", link: null }, "loading"],
    ["signed in, not linked yet", ready(), { ...base, link: "unlinked" }, "link"],
    ["linking in progress", ready(), { ...base, link: "linking" }, "link"],
    ["linked, first sync not yet reported", ready(), { ...base, link: "linked" }, "syncing"],
    ["syncing", ready(), { ...base, engine: { state: "syncing", pending: 2 } }, "syncing"],
    ["everything confirmed", ready(), { ...base, engine: idle(0, 5) }, "safe"],
    ["idle but nothing has succeeded yet", ready(), { ...base, engine: idle(0, null) }, "syncing"],
    ["writes waiting to be sent", ready(), { ...base, engine: idle(3, 5) }, "pending"],
    ["no network", ready(), { ...base, engine: { state: "offline", pending: 1, message: "x" } }, "offline"],
    ["a failure that needs the person", ready(), { ...base, engine: { state: "error", pending: 1, failure: { code: "unauthorized", message: "x" } } }, "error"],
    ["data that a reload would lose", ready(false), { ...base, link: "unlinked" }, "volatile"],
    ["memory-only data that the cloud already holds", ready(false), { ...base, engine: idle(0, 5) }, "safe"],
    ["memory-only data not yet sent", ready(false), { ...base, engine: idle(2, 5) }, "volatile"],
  ])("%s", (_name, state, snapshot, kind) => {
    expect(indicatorKind(state, snapshot)).toBe(kind);
  });
});

function show(test: TestRuntime) {
  const boot = async (): Promise<AppRuntime> => test.runtime;
  return render(
    <LocaleProvider initial="it">
      <MemoryRouter>
        <DataProvider boot={boot}>
          <SyncIndicator />
        </DataProvider>
      </MemoryRouter>
    </LocaleProvider>,
  );
}

async function linked(options: { cloud?: FakeCloud } = {}): Promise<TestRuntime> {
  const test = await createTestRuntime({ signedIn: true, ...options });
  await expect.poll(() => test.runtime.sync.getSnapshot().auth).toBe("signed-in");
  await test.runtime.sync.beginLink();
  await test.runtime.sync.applyLink("merge", false);
  await expect.poll(() => test.runtime.sync.getSnapshot().link).toBe("synced");
  return test;
}

describe("the indicator in the shell", () => {
  it("says nothing while the data simply lives on this device: no account, nothing to report", async () => {
    show(await createTestRuntime());
    // First «checking», then nothing at all: the person has no account, so there is nothing to tell.
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(screen.queryByRole("link", { name: /Non collegato/ })).toBeNull();
  });

  it("is a link to the account screen that names its state, so assistive technology reads both", async () => {
    show(await createTestRuntime({ signedIn: true }));
    const link = await screen.findByRole("link", { name: /Da collegare/ });
    expect(link.getAttribute("href")).toBe("/account");
    expect(link.textContent).toContain("Apri Account e sincronizzazione");
    expect(link.closest('[role="status"]')).not.toBeNull();
  });

  it("asks to link a device that is signed in but not linked", async () => {
    const test = await createTestRuntime({ signedIn: true });
    show(test);
    expect(await screen.findByRole("link", { name: /Da collegare/ })).toBeTruthy();
  });

  it("says the data is safe once everything is confirmed, and follows a new write and its confirmation", async () => {
    const test = await linked();
    show(test);
    expect(await screen.findByRole("link", { name: /Dati al sicuro/ })).toBeTruthy();
    test.cloud.failWith = { status: 0, code: "", message: "Failed to fetch" };
    await putRecord(test.runtime.data.ctx, { collection: "sandbox", id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }, { text: "x" });
    expect(await screen.findByRole("link", { name: /Offline/ })).toBeTruthy();
    test.cloud.failWith = null;
    await test.runtime.sync.syncNow();
    expect(await screen.findByRole("link", { name: /Dati al sicuro/ })).toBeTruthy();
  });

  it("offers a fix when the sign-in is no longer valid", async () => {
    const test = await linked();
    test.cloud.failWith = { status: 401, code: "PGRST301", message: "JWT expired" };
    await putRecord(test.runtime.data.ctx, { collection: "sandbox", id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }, { text: "x" });
    show(test);
    expect(await screen.findByRole("link", { name: /Errore: risolvi/ })).toBeTruthy();
  });

  it("declares data that lives in memory only", async () => {
    show(await createTestRuntime({ durable: false }));
    expect(await screen.findByRole("link", { name: /Solo in memoria/ })).toBeTruthy();
  });

  it("speaks English when the language is English", async () => {
    const test = await createTestRuntime({ signedIn: true });
    render(
      <LocaleProvider initial="en">
        <MemoryRouter>
          <DataProvider boot={async () => test.runtime}>
            <SyncIndicator />
          </DataProvider>
        </MemoryRouter>
      </LocaleProvider>,
    );
    expect(await screen.findByRole("link", { name: /To be linked/ })).toBeTruthy();
  });
});
