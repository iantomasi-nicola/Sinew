import { canonicalJson, exportBackup, exportFullBackup, putRecord, type Json } from "@sinew/data";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataProvider } from "../data/AppData";
import type { AppRuntime } from "../data/types";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { createImageStore } from "../features/foods/photo/backup-port";
import { sharedPhotoLocal } from "../features/foods/photo/browser";
import { FakeCloud } from "../test-support/fake-cloud";
import { createTestRuntime, TEST_ACCOUNT, type TestRuntime } from "../test-support/runtime";
import { PaletteProvider } from "../theme/PaletteProvider";
import { memoryRouter } from "../test-support/router";

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const note = (n: number, text: string) => ({ collection: "sandbox", id: id(n), hlc: `${String(1_700_000_000_000 + n).padStart(15, "0")}:000000:other`, deleted: false, data: { text } });

async function open(path: string, test: TestRuntime, locale: "it" | "en" = "it") {
  const boot = async (): Promise<AppRuntime> => test.runtime;
  const { router, routed } = memoryRouter(path);
  render(
    <PaletteProvider>
      <LocaleProvider initial={locale}>
        <DataProvider boot={boot}>
          {routed}
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
  return router;
}

const localRecords = async (test: TestRuntime): Promise<string[]> => (await test.runtime.data.store.list("sandbox")).map((r) => r.id).sort();

afterEach(() => vi.restoreAllMocks());

describe("Account", () => {
  it("without a cloud it says so plainly and has no sign-in form", async () => {
    await open("/account", await createTestRuntime({ configured: false }));
    expect(await screen.findByText("Solo su questo dispositivo")).toBeTruthy();
    expect(screen.queryByLabelText("Password")).toBeNull();
  });

  it("offers sign-in only: registrations are closed and there is no way to create an account", async () => {
    await open("/account", await createTestRuntime());
    await screen.findByLabelText("Password");
    expect(screen.getByText(/Le registrazioni sono chiuse/)).toBeTruthy();
    expect(screen.queryByText(/registrati|crea un account|sign up/i)).toBeNull();
  });

  it("asks for both fields, and a wrong password is explained in words without losing what was typed", async () => {
    const test = await createTestRuntime();
    await open("/account", test);
    await userEvent.click(await screen.findByRole("button", { name: "Accedi" }));
    expect(await screen.findByText("Scrivi e-mail e password")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("E-mail"), TEST_ACCOUNT.email);
    await userEvent.type(screen.getByLabelText("Password"), "wrong");
    await userEvent.click(screen.getByRole("button", { name: "Accedi" }));
    expect(await screen.findByText("E-mail o password non corrette.")).toBeTruthy();
    expect((screen.getByLabelText("E-mail") as HTMLInputElement).value).toBe(TEST_ACCOUNT.email);
  });

  it("explains a network failure and a rate limit, never a blank page", async () => {
    const test = await createTestRuntime();
    await open("/account", test);
    await userEvent.type(await screen.findByLabelText("E-mail"), TEST_ACCOUNT.email);
    await userEvent.type(screen.getByLabelText("Password"), TEST_ACCOUNT.password);
    test.gateway!.failNextSignIn = { code: "network", message: "Failed to fetch" };
    await userEvent.click(screen.getByRole("button", { name: "Accedi" }));
    expect(await screen.findByText("Non riesco a raggiungere il cloud. Controlla la connessione.")).toBeTruthy();
    test.gateway!.failNextSignIn = { code: "rate-limited", message: "429" };
    await userEvent.click(screen.getByRole("button", { name: "Accedi" }));
    expect(await screen.findByText("Troppi tentativi. Aspetta un minuto e riprova.")).toBeTruthy();
  });

  it("Enter in the password field signs in, and the screen then offers the first link", async () => {
    const test = await createTestRuntime();
    await open("/account", test);
    await userEvent.type(await screen.findByLabelText("E-mail"), TEST_ACCOUNT.email);
    await userEvent.type(screen.getByLabelText("Password"), `${TEST_ACCOUNT.password}{Enter}`);
    expect(await screen.findByText(TEST_ACCOUNT.email)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Controlla i dati" })).toBeTruthy();
    expect(test.runtime.sync.getSnapshot().auth).toBe("signed-in");
  });

  it("signing out says what it leaves alone, and returns to the sign-in form", async () => {
    const test = await createTestRuntime({ signedIn: true });
    await open("/account", test);
    expect(await screen.findByText(/i dati qui restano/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Esci" }));
    expect(await screen.findByLabelText("Password")).toBeTruthy();
  });

  it("is available in English", async () => {
    await open("/account", await createTestRuntime(), "en");
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Account and sync");
  });
});

describe("first link screen", () => {
  async function withCloud() {
    const cloud = new FakeCloud();
    cloud.seed([note(10, "from the cloud"), note(11, "also from the cloud")]);
    const test = await createTestRuntime({ cloud, signedIn: true });
    await expect.poll(() => test.runtime.sync.getSnapshot().auth).toBe("signed-in");
    await putRecord(test.runtime.data.ctx, { collection: "sandbox", id: id(1) }, { text: "local" });
    return test;
  }

  it("counts both sides before changing anything, and recommends merging", async () => {
    const test = await withCloud();
    await open("/account/link", test);
    expect(await screen.findByText("Dati trovati")).toBeTruthy();
    const here = screen.getByText("Su questo dispositivo").parentElement as HTMLElement;
    const cloud = screen.getByText("Nel cloud").parentElement as HTMLElement;
    expect(within(here).getByText("1")).toBeTruthy();
    expect(within(cloud).getByText("2")).toBeTruthy();
    expect(screen.getByText("Consigliato")).toBeTruthy();
    expect(screen.getByText("Hai dati da entrambe le parti: unire non ne perde nessuno.")).toBeTruthy();
    expect(test.cloud.calls.filter((c) => c.fn === "push_records")).toHaveLength(0);
    expect(await localRecords(test)).toEqual([id(1)]);
  });

  it("says which side is empty", async () => {
    const test = await createTestRuntime({ signedIn: true, cloud: new FakeCloud() });
    await open("/account/link", test);
    expect(await screen.findByText("Non c'è niente da una parte né dall'altra: unire va bene.")).toBeTruthy();
  });

  it("merge needs one press and lands on the account screen with what was chosen", async () => {
    const test = await withCloud();
    const router = await open("/account/link", test);
    await userEvent.click(await screen.findByRole("button", { name: "Unisci" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/account"));
    expect(await screen.findByText(/Hai scelto di unire/)).toBeTruthy();
    expect(await localRecords(test)).toEqual([id(1), id(10), id(11)]);
  });

  it("replacing data asks first; cancelling changes nothing; the explicit confirmation does", async () => {
    const test = await withCloud();
    const router = await open("/account/link", test);
    await userEvent.click(await screen.findByRole("button", { name: "Usa il cloud…" }));
    expect(screen.getByText(/Stai per sostituire i dati di questo dispositivo con quelli del cloud/)).toBeTruthy();
    expect(await localRecords(test)).toEqual([id(1)]);
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(screen.queryByText("Confermi?")).toBeNull();
    expect(await localRecords(test)).toEqual([id(1)]);

    await userEvent.click(screen.getByRole("button", { name: "Usa il cloud…" }));
    await userEvent.click(screen.getByRole("button", { name: "Sì, usa il cloud" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/account"));
    expect(await localRecords(test)).toEqual([id(10), id(11)]);
  });

  it("the replacing choice for the cloud is blocked while some cloud rows are invalid", async () => {
    const cloud = new FakeCloud();
    cloud.seed([note(10, "ok")]);
    // A row the data layer refuses: the collection name has a capital letter.
    cloud.seed([{ ...note(11, "bad"), collection: "Bad Name" }]);
    const test = await createTestRuntime({ cloud, signedIn: true });
    await open("/account/link", test);
    expect(await screen.findByText(/non sono valide e sono in quarantena/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Usa il cloud…" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Unisci" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("an unreachable cloud is explained with a way to try again", async () => {
    const test = await createTestRuntime({ signedIn: true });
    test.cloud.failWith = { status: 0, code: "", message: "Failed to fetch" };
    await open("/account/link", test);
    expect(await screen.findByText("Non riesco a leggere il cloud")).toBeTruthy();
    test.cloud.failWith = null;
    await userEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(await screen.findByText("Dati trovati")).toBeTruthy();
  });

  it("a signed-out visitor is sent to the account screen", async () => {
    const router = await open("/account/link", await createTestRuntime());
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/account"));
  });

  it("a device that is already linked says so instead of asking again", async () => {
    const test = await withCloud();
    await test.runtime.sync.beginLink();
    await test.runtime.sync.applyLink("merge", false);
    await open("/account/link", test);
    expect(await screen.findByText("Questo dispositivo è già collegato.")).toBeTruthy();
  });
});

function stubDownloads() {
  const blobs: Blob[] = [];
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (blob: Blob) => (blobs.push(blob), "blob:test"), revokeObjectURL: () => undefined }));
  const clicks: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push(this.download);
  });
  return { blobs, clicks };
}

describe("Settings › About", () => {
  it("tells which version and build of the app is running", async () => {
    await open("/settings", await createTestRuntime());
    expect(await screen.findByText("Versione 0.0.0 · build test · 1970\u201101\u201101")).toBeTruthy();
  });
});

describe("Settings › Data", () => {
  it("starts closed, and shows what is on the device once opened", async () => {
    const test = await createTestRuntime();
    await putRecord(test.runtime.data.ctx, { collection: "sandbox", id: id(1) }, { text: "a" });
    await open("/settings", test);
    const section = (await screen.findByText("Dati", { selector: "summary" })).closest("details") as HTMLDetailsElement;
    expect(section.open).toBe(false);
    await userEvent.click(screen.getByText("Dati", { selector: "summary" }));
    const row = (await screen.findByText("Record su questo dispositivo")).nextElementSibling as HTMLElement;
    await vi.waitFor(() => expect(row.textContent).toBe("1"));
  });

  it("exports a backup file that the same app can read back", async () => {
    const { blobs, clicks } = stubDownloads();
    const test = await createTestRuntime();
    await putRecord(test.runtime.data.ctx, { collection: "sandbox", id: id(1) }, { text: "a" });
    await open("/settings", test);
    await userEvent.click(await screen.findByRole("button", { name: "Esporta backup" }));
    await vi.waitFor(() => expect(clicks).toHaveLength(1));
    expect(clicks[0]).toMatch(/^sinew-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const text = await blobs[0]?.text();
    expect(JSON.parse(text ?? "{}")).toMatchObject({ format: "sinew-backup", version: 1, records: [{ collection: "sandbox", id: id(1) }] });
    expect(await screen.findByText("File scaricato.")).toBeTruthy();
  });

  it("declares data that lives in memory only, with what to do about it", async () => {
    await open("/settings", await createTestRuntime({ durable: false }));
    expect(await screen.findByText("Dati solo in memoria")).toBeTruthy();
  });

  it("shows what was discarded as invalid, and why", async () => {
    const test = await createTestRuntime();
    await test.store.quarantine([{ id: "q1", source: "remote", code: "invalid-record", reason: "rows[0]: collection: invalid", payload: {}, quarantinedAt: 1 }]);
    await open("/settings", test);
    expect(await screen.findByText("Dati scartati perché non validi (1)")).toBeTruthy();
    expect(screen.getByText("rows[0]: collection: invalid")).toBeTruthy();
  });
});

/** A backup file with a correct checksum, built the way the data layer reads it. */
function backupText(records: readonly Json[]): string {
  const checksum = `sha256:${createHash("sha256").update(canonicalJson(records)).digest("hex")}`;
  return JSON.stringify({ format: "sinew-backup", version: 1, exportedAt: 1_700_000_000_000, checksum, records });
}

const upload = async (text: string, name = "backup.json") => userEvent.upload(await screen.findByLabelText("Scegli il file", { selector: "input" }), new File([text], name, { type: "application/json" }));

describe("Restore screen", () => {
  it("round trip: a backup exported here previews, merges and shows the new records", async () => {
    const source = await createTestRuntime();
    await putRecord(source.runtime.data.ctx, { collection: "sandbox", id: id(1) }, { text: "a" });
    await putRecord(source.runtime.data.ctx, { collection: "sandbox", id: id(2) }, { text: "b" });
    const text = await exportBackup(source.runtime.data.ctx);

    const target = await createTestRuntime();
    await open("/settings/restore", target);
    await upload(text);
    expect(await screen.findByText("Record nel file")).toBeTruthy();
    expect((screen.getByText("Record nel file").nextElementSibling as HTMLElement).textContent).toBe("2");
    expect(await localRecords(target)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Unisci" }));
    expect(await screen.findByText("Fatto")).toBeTruthy();
    expect(screen.getByText(/Aggiunti 2/)).toBeTruthy();
    expect(await localRecords(target)).toEqual([id(1), id(2)]);
  });

  it("replacing needs a confirmation, keeps a restore point, and can be undone", async () => {
    const target = await createTestRuntime();
    await putRecord(target.runtime.data.ctx, { collection: "sandbox", id: id(9) }, { text: "mine" });
    await open("/settings/restore", target);
    await upload(backupText([note(1, "from the file")]));
    await userEvent.click(await screen.findByRole("button", { name: "Sostituisci tutto…" }));
    expect(await localRecords(target)).toEqual([id(9)]);
    await userEvent.click(screen.getByRole("button", { name: "Sì, sostituisci" }));
    expect(await screen.findByText(/Ripristinati 1/)).toBeTruthy();
    expect(await localRecords(target)).toEqual([id(1)]);
    expect(await target.runtime.data.store.listRestorePoints()).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "Annulla il ripristino" }));
    expect(await screen.findByText("Annullato: i dati sono tornati com'erano prima.")).toBeTruthy();
    expect(await localRecords(target)).toEqual([id(9)]);
  });

  it("invalid rows are quarantined, shown, and do not block the valid ones", async () => {
    const target = await createTestRuntime();
    await open("/settings/restore", target);
    await upload(backupText([note(1, "fine"), { collection: "Bad Name", id: id(2), data: {}, hlc: "x", deleted: false }]));
    await userEvent.click(await screen.findByRole("button", { name: "Unisci" }));
    expect(await screen.findByText(/1 righe non valide messe in quarantena/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Vedi le righe scartate" })).toBeTruthy();
    expect(await localRecords(target)).toEqual([id(1)]);
    expect(await target.runtime.data.store.listQuarantine()).toHaveLength(1);
  });

  it("shows before importing what the file would do, and writes nothing until a button is pressed", async () => {
    const target = await createTestRuntime();
    await putRecord(target.runtime.data.ctx, { collection: "sandbox", id: id(1) }, { text: "mine" });
    await open("/settings/restore", target);
    const newer = { ...note(1, "newer in the file"), hlc: `${String(Date.now() + 60_000).padStart(15, "0")}:000000:other` };
    await upload(backupText([newer, note(2, "new"), { collection: "Bad Name", id: id(3), data: {}, hlc: "x", deleted: false }]));
    const facts = await screen.findByText("Sostituirebbero una versione più vecchia");
    const row = (label: string): string => within(screen.getByText(label).closest("div") as HTMLElement).getByText(/^\d+$/).textContent ?? "";
    expect(facts).toBeTruthy();
    expect([row("Record nuovi"), row("Sostituirebbero una versione più vecchia"), row("Righe non valide")]).toEqual(["1", "1", "1"]);
    expect(await localRecords(target)).toEqual([id(1)]);
    expect(await target.runtime.data.store.listQuarantine()).toHaveLength(0);
  });

  it("a damaged file is refused with its reason and changes nothing", async () => {
    const target = await createTestRuntime();
    await putRecord(target.runtime.data.ctx, { collection: "sandbox", id: id(9) }, { text: "mine" });
    await open("/settings/restore", target);
    await upload(backupText([note(1, "fine")]).replace("fine", "altered"));
    expect(await screen.findByText(/modificato o danneggiato/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Unisci" })).toBeNull();
    expect(await localRecords(target)).toEqual([id(9)]);
    expect(await target.runtime.data.store.listQuarantine()).toHaveLength(1);
  });

  it("a file that is not a backup is recognised before anything is offered", async () => {
    const target = await createTestRuntime();
    await open("/settings/restore", target);
    await upload('{"hello": 1}', "other.json");
    expect(await screen.findByText(/Questo non sembra un backup di Sinew/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Unisci" })).toBeNull();
    expect(await target.runtime.data.store.listQuarantine()).toHaveLength(0);
  });
});

describe("Restore screen: full backup with photos", () => {
  const PATH = `progress/${id(7)}.webp`;
  const webp = Uint8Array.from({ length: 40 }, (_, i) => (i < 4 ? "RIFF".charCodeAt(i) : i >= 8 && i < 12 ? "WEBP".charCodeAt(i - 8) : 5));

  it("previews the pictures, then restores records and pictures, and says what it added", async () => {
    const source = await createTestRuntime();
    await putRecord(source.runtime.data.ctx, { collection: "progress_photos", id: id(7) }, { id: id(7), day: "2026-11-01", view: "front", path: PATH, bytes: 40, updatedAt: 1_000 });
    await sharedPhotoLocal().putBlob({ path: PATH, blob: new Blob([webp], { type: "image/webp" }), updatedAt: 1_000 });
    const exported = await exportFullBackup(source.runtime.data.ctx, createImageStore(sharedPhotoLocal(), null));
    expect(exported).toMatchObject({ images: 1, missing: 0 });
    await sharedPhotoLocal().deleteBlob(PATH);

    const target = await createTestRuntime();
    await open("/settings/restore", target);
    await upload(exported.text);
    expect((await screen.findByText("Foto nel file")).nextElementSibling?.textContent).toMatch(/^1 · /);
    expect(await sharedPhotoLocal().getBlob(PATH)).toBeUndefined();
    await userEvent.click(screen.getByRole("button", { name: "Unisci" }));
    expect(await screen.findByText(/Foto aggiunte 1/)).toBeTruthy();
    expect((await sharedPhotoLocal().getBlob(PATH))?.updatedAt).toBe(1_000);
    expect((await target.runtime.data.store.list("progress_photos")).map((r) => r.id)).toEqual([id(7)]);
    await sharedPhotoLocal().deleteBlob(PATH);
  });

  it("a full backup with an altered list of photos is refused before anything is offered, and noted without the pictures", async () => {
    const source = await createTestRuntime();
    await putRecord(source.runtime.data.ctx, { collection: "progress_photos", id: id(7) }, { id: id(7), day: "2026-11-01", view: "front", path: PATH, bytes: 40, updatedAt: 1_000 });
    await sharedPhotoLocal().putBlob({ path: PATH, blob: new Blob([webp], { type: "image/webp" }), updatedAt: 1_000 });
    const exported = await exportFullBackup(source.runtime.data.ctx, createImageStore(sharedPhotoLocal(), null));
    await sharedPhotoLocal().deleteBlob(PATH);
    const altered = exported.text.replace(PATH, `progress/${id(8)}.webp`);

    const target = await createTestRuntime();
    await open("/settings/restore", target);
    await upload(altered);
    expect(await screen.findByText(/modificato o danneggiato/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Unisci" })).toBeNull();
    const held = await target.runtime.data.store.listQuarantine();
    expect(held).toHaveLength(1);
    expect(JSON.stringify(held[0]?.payload)).not.toContain("UklGR");
  });
});
