import { exportBackup } from "@sinew/data";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { fakeAi, openCapture } from "../foods/capture/test-support";
import { fakeReference } from "../foods/reference/test-support";

/*
  Settings › AI keys. The key below is invented; the tests check where it goes (the device secrets) and where it never goes.
*/

const KEY = "test-key-not-real-0123456789";
const field = (): HTMLInputElement => screen.getByLabelText("Chiave") as HTMLInputElement;

async function openKeys(path = "/settings", saved?: string) {
  const test = await createTestRuntime();
  if (saved !== undefined) await test.runtime.data.store.setSecret("ai.gemini.key", saved);
  const ai = fakeAi({ key: false });
  const opened = await openCapture(path, test, { ai });
  return { ...opened, test, ai, user: userEvent.setup() };
}

describe("Settings › AI keys", () => {
  it("is closed until opened, explains that the key stays on the device, and has nothing saved at first", async () => {
    const { user } = await openKeys();
    const summary = await screen.findByText("Chiavi AI", { selector: "summary" });
    expect((summary.closest("details") as HTMLDetailsElement).open).toBe(false);
    await user.click(summary);
    expect(await screen.findByText(/La chiave resta solo su questo dispositivo/)).toBeTruthy();
    expect(screen.getAllByText("Nessuna chiave salvata.")).toHaveLength(2);
    expect(screen.getByRole("link", { name: /^Ottieni una chiave Gemini$/ }).getAttribute("href")).toBe("https://aistudio.google.com/apikey");
  });

  it("opens by itself when reached from the Photo button (the address ends in #ai-keys)", async () => {
    await openKeys("/settings#ai-keys");
    const summary = await screen.findByText("Chiavi AI", { selector: "summary" });
    expect((summary.closest("details") as HTMLDetailsElement).open).toBe(true);
  });

  it("refuses what cannot be a key, saves a good one in the device secrets only, and shows it masked", async () => {
    const { user, test } = await openKeys();
    await user.click(await screen.findByText("Chiavi AI", { selector: "summary" }));
    await user.click(await screen.findByLabelText("Chiave"));
    await user.paste("troppo corta");
    await user.click(screen.getByRole("button", { name: "Salva la chiave" }));
    expect(await screen.findByText("Questa non sembra una chiave: controlla di averla copiata per intero, senza spazi.")).toBeTruthy();
    expect(await test.runtime.data.store.secrets()).toEqual({});

    await user.clear(field());
    await user.paste(`  ${KEY}  `);
    await user.click(screen.getByRole("button", { name: "Salva la chiave" }));
    expect(await screen.findByText("Chiave salvata su questo dispositivo.")).toBeTruthy();
    expect(await test.runtime.data.store.secrets()).toEqual({ "ai.gemini.key": KEY });
    // Masked on screen: start and end, never the whole key, and the field is gone.
    expect(screen.getByText("test••••6789")).toBeTruthy();
    expect(document.body.textContent).not.toContain(KEY);
    expect(screen.queryByLabelText("Chiave")).toBeNull();

    // And never in the backup.
    expect(await exportBackup(test.runtime.data.ctx)).not.toContain(KEY);
  });

  it("tests the connection and says in a line whether it works", async () => {
    const { user, ai } = await openKeys("/settings", KEY);
    ai.checks = ["ok", { kind: "auth", status: 401, message: "x" }];
    await user.click(await screen.findByText("Chiavi AI", { selector: "summary" }));
    await user.click(await screen.findByRole("button", { name: "Prova connessione" }));
    expect(await screen.findByText("Funziona: il servizio accetta la chiave.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Prova connessione" }));
    expect(await screen.findByText("Il servizio AI rifiuta la chiave: controllala in Impostazioni.")).toBeTruthy();
    expect(screen.queryByText("Funziona: il servizio accetta la chiave.")).toBeNull();
  });

  it("replaces a key, and deletes it from the device", async () => {
    const { user, test } = await openKeys("/settings", KEY);
    await user.click(await screen.findByText("Chiavi AI", { selector: "summary" }));
    await user.click(await screen.findByRole("button", { name: "Sostituisci" }));
    await user.click(await screen.findByLabelText("Chiave"));
    await user.paste("another-key-not-real-9876543210");
    await user.click(screen.getByRole("button", { name: "Salva la chiave" }));
    await screen.findByText("Chiave salvata su questo dispositivo.");
    expect(await test.runtime.data.store.secrets()).toEqual({ "ai.gemini.key": "another-key-not-real-9876543210" });

    await user.click(screen.getByRole("button", { name: "Elimina" }));
    expect(await screen.findByText("Chiave eliminata da questo dispositivo.")).toBeTruthy();
    expect(await test.runtime.data.store.secrets()).toEqual({});
    expect(screen.getAllByText("Nessuna chiave salvata.")).toHaveLength(2);
  });

  it("keeps the USDA key in its own device secret, masked, never in the backup, and tests it against the database", async () => {
    const test = await createTestRuntime();
    const reference = fakeReference({ kind: "rate-limited", demoKey: false });
    await openCapture("/settings", test, { ai: fakeAi({ key: false }), reference });
    const user = userEvent.setup();
    await user.click(await screen.findByText("Chiavi AI", { selector: "summary" }));
    expect(await screen.findByText(/Senza, Sinew usa la chiave di prova condivisa, che permette 30 richieste all'ora e 50 al giorno/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ottieni una chiave USDA gratuita" }).getAttribute("href")).toBe("https://fdc.nal.usda.gov/api-key.html");
    await user.click(screen.getByLabelText("Chiave USDA"));
    await user.paste("usda-key-not-real-0123456789");
    await user.click(screen.getByRole("button", { name: "Memorizza la chiave USDA" }));
    expect(await screen.findByText("Chiave salvata su questo dispositivo.")).toBeTruthy();
    expect(await test.runtime.data.store.secrets()).toEqual({ "reference.fdc.key": "usda-key-not-real-0123456789" });
    expect(document.body.textContent).not.toContain("usda-key-not-real-0123456789");
    expect(await exportBackup(test.runtime.data.ctx)).not.toContain("usda-key-not-real-0123456789");
    await user.click(screen.getByRole("button", { name: "Prova connessione" }));
    expect(await screen.findByText("USDA ha raggiunto il limite di richieste: riprova più tardi.")).toBeTruthy();
    expect(reference.searches).toEqual(["apple"]);
  });
});
