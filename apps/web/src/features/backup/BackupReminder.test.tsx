import { putRecord } from "@sinew/data";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BACKUP_STATE_KEY, readBackupState } from "../../data/backup-state";
import type { AppRuntime } from "../../data/types";
import { LocaleProvider } from "../../i18n/LocaleProvider";
import { createTestRuntime, memoryKeyValue } from "../../test-support/runtime";
import { BackupReminder } from "./BackupReminder";
import type { BackupDeps } from "./useBackup";

const DAY = 86_400_000;
const idle: NonNullable<BackupDeps["updates"]> = { getSnapshot: () => "idle", subscribe: () => () => undefined };

async function withData(): Promise<AppRuntime> {
  const { runtime } = await createTestRuntime();
  const written = await putRecord(runtime.data.ctx, { collection: "sandbox", id: "00000000-0000-4000-8000-000000000001" }, { text: "synthetic" });
  if (!written.ok) throw new Error(JSON.stringify(written.error));
  return runtime;
}

function show(runtime: AppRuntime, deps: BackupDeps, locale: "it" | "en" = "it") {
  render(
    <LocaleProvider initial={locale}>
      <BackupReminder runtime={runtime} deps={deps} />
    </LocaleProvider>,
  );
}

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("the backup reminder on Today", () => {
  it("is not there for an empty archive", async () => {
    const { runtime } = await createTestRuntime();
    show(runtime, { kv: memoryKeyValue(), updates: idle });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("asks once data exists and no backup was ever made, in one tap, and then goes away", async () => {
    const runtime = await withData();
    show(runtime, { kv: memoryKeyValue(), updates: idle });
    expect(await screen.findByText("Nessun backup fatto finora")).toBeTruthy();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:t"), revokeObjectURL: vi.fn() }));
    await userEvent.click(screen.getByRole("button", { name: "Esporta backup completo" }));
    expect(await screen.findByText("Backup completo scaricato.")).toBeTruthy();
    expect(readBackupState({ get: (k) => localStorage.getItem(k), set: () => undefined }).lastBackupAt).toBeTypeOf("number");
    expect(screen.queryByRole("button", { name: "Esporta backup completo" })).toBeNull();
  });

  it("is one block like the cards, with the export as the only strong action and the plain «Non ora» beside it", async () => {
    const runtime = await withData();
    show(runtime, { kv: memoryKeyValue(), updates: idle });
    const block = await screen.findByRole("complementary");
    const strong = within(block).getByRole("button", { name: "Esporta backup completo" });
    const quiet = within(block).getByRole("button", { name: "Non ora" });
    expect(strong.className).toMatch(/tonal/);
    expect(quiet.className).not.toMatch(/filled|tonal/);
  });

  it("«Non ora» hides it for the declared days and is written to the device settings", async () => {
    const runtime = await withData();
    const kv = memoryKeyValue();
    show(runtime, { kv, updates: idle });
    await userEvent.click(await screen.findByRole("button", { name: "Non ora" }));
    expect(screen.queryByText("Nessun backup fatto finora")).toBeNull();
    const saved = readBackupState(kv);
    expect(saved.snoozedUntil).toBeGreaterThan(runtime.data.ctx.now() + 2 * DAY);
  });

  it("is quiet while the last backup is recent, and speaks when it is old and the data changed since", async () => {
    const runtime = await withData();
    const recent = memoryKeyValue();
    recent.set(BACKUP_STATE_KEY, JSON.stringify({ lastBackupAt: runtime.data.ctx.now() - 3 * DAY, snoozedUntil: null }));
    show(runtime, { kv: recent, updates: idle });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("button", { name: "Esporta backup completo" })).toBeNull();
  });

  it("an old backup (and changes since) shows its age in days, in English too", async () => {
    const runtime = await withData();
    // The synthetic record is stamped «now»; a backup 20 days old predates it.
    const kv = memoryKeyValue();
    kv.set(BACKUP_STATE_KEY, JSON.stringify({ lastBackupAt: runtime.data.ctx.now() - 20 * DAY, snoozedUntil: null }));
    show(runtime, { kv, updates: idle }, "en");
    expect(await screen.findByText("Last backup: 20 days ago")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Export full backup" })).toBeTruthy();
  });

  it("before an update it asks even for a recent backup, and cannot be snoozed", async () => {
    const runtime = await withData();
    const kv = memoryKeyValue();
    kv.set(BACKUP_STATE_KEY, JSON.stringify({ lastBackupAt: runtime.data.ctx.now() - 1000, snoozedUntil: null }));
    // Something changed after that backup.
    await putRecord(runtime.data.ctx, { collection: "sandbox", id: "00000000-0000-4000-8000-000000000002" }, { text: "newer" });
    show(runtime, { kv, updates: { getSnapshot: () => "ready", subscribe: () => () => undefined } });
    expect(await screen.findByText(/Sta per arrivare un aggiornamento/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Non ora" })).toBeNull();
  });
});
