import { expect, test, type Page } from "./support/test";
import { liveNowMs, nowMs } from "./support/clock";
import { FakeCloud } from "../../../apps/web/src/test-support/fake-cloud";
import { backupWith, note, type NoteRecord } from "./support/backup-file";
import { ACCOUNT, installFakeSupabase } from "./support/fake-supabase";

/** Page errors and console errors, so every test can assert the app stayed clean. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

/** Everything that left the browser towards a host other than the app itself. */
function watchExternal(page: Page): string[] {
  const external: string[] = [];
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (url.hostname !== "localhost") external.push(`${r.method()} ${url.origin}`);
  });
  return external;
}

async function importNotes(page: Page, notes: readonly NoteRecord[]): Promise<void> {
  await page.goto("/settings/restore");
  await page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: backupWith(notes) });
  await expect(page.getByText("Record nel file")).toBeVisible();
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fatto" })).toBeVisible();
}

/** The number of records on this device, read from Settings › Data. */
async function deviceRecords(page: Page): Promise<number> {
  await page.goto("/settings");
  await page.getByText("Dati", { exact: true }).click();
  const value = page.locator("dt", { hasText: "Record su questo dispositivo" }).locator("+ dd");
  await expect(value).not.toHaveText("…");
  return Number(await value.textContent());
}

async function signIn(page: Page, password: string = ACCOUNT.password): Promise<void> {
  await page.goto("/account");
  await page.getByLabel("E-mail").fill(ACCOUNT.email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
}

const indicator = (page: Page, words: string) => page.getByRole("link", { name: new RegExp(words) });

test("a local change survives a reload and the app keeps working offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  await importNotes(page, [note(1, "uno"), note(2, "due"), note(3, "tre")]);
  expect(await deviceRecords(page)).toBe(3);
  await page.reload();
  await page.getByText("Dati", { exact: true }).click();
  await expect(page.locator("dt", { hasText: "Record su questo dispositivo" }).locator("+ dd")).toHaveText("3");

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/settings");
  await page.getByText("Dati", { exact: true }).click();
  await expect(page.locator("dt", { hasText: "Record su questo dispositivo" }).locator("+ dd")).toHaveText("3");
  expect(errors.filter((e) => !e.includes("net::ERR_INTERNET_DISCONNECTED"))).toEqual([]);
});

test("without an account the header stays quiet, and the account page offers sign-in only", async ({ page, context }) => {
  await installFakeSupabase(context);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Non collegato|Dati al sicuro/ })).toHaveCount(0);
  await page.goto("/account");
  await expect(page.getByRole("heading", { level: 1, name: "Account e sincronizzazione" })).toBeVisible();
  await expect(page.getByLabel("E-mail")).toBeVisible();
  await expect(page.getByText(/registrati|crea un account|sign up/i)).toHaveCount(0);
});

test("a wrong password says so in words and signs nobody in", async ({ page, context }) => {
  await installFakeSupabase(context);
  await signIn(page, "sbagliata");
  await expect(page.getByText("E-mail o password non corrette.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Accedi", exact: true })).toBeVisible();
  await expect(indicator(page, "Non collegato")).toHaveCount(0);
});

test("signing in, choosing to merge and syncing puts local and cloud data together, with nothing sent before the choice", async ({ page, context }) => {
  const errors = watchErrors(page);
  const external = watchExternal(page);
  const cloud = new FakeCloud(liveNowMs);
  cloud.seed([{ collection: "sandbox", id: note(10, "").id, hlc: `${String(nowMs() - 120_000).padStart(15, "0")}:000000:other`, deleted: false, data: { text: "dal cloud" } }]);
  const fake = await installFakeSupabase(context, cloud);

  await importNotes(page, [note(1, "uno"), note(2, "due")]);
  await signIn(page);
  await expect(page.getByRole("heading", { name: "Collega questo dispositivo" })).toBeVisible();
  await expect(indicator(page, "Da collegare")).toBeVisible();
  expect(cloud.calls.filter((c) => c.fn === "push_records")).toHaveLength(0);

  await page.getByRole("button", { name: "Controlla i dati" }).click();
  await expect(page).toHaveURL("/account/link");
  await expect(page.getByText("Dati trovati")).toBeVisible();
  const sides = page.locator("p", { hasText: /^(Su questo dispositivo|Nel cloud)$/ }).locator("+ p");
  await expect(sides).toHaveText(["2", "1"]);
  await expect(page.getByText("Consigliato")).toBeVisible();
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(sideways).toBe(false);

  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page).toHaveURL("/account");
  await expect(indicator(page, "Dati al sicuro")).toBeVisible();
  await expect.poll(() => cloud.all().length).toBe(3);
  expect(await deviceRecords(page)).toBe(3);
  expect(errors).toEqual([]);
  // Nothing but the faked project was ever contacted, and every request to it was answered here.
  expect(external.every((e) => e.endsWith(".supabase.co"))).toBe(true);
  expect(fake.answered.length).toBeGreaterThan(0);
});

test("the choices that replace data ask first, and nothing changes until the second, explicit press", async ({ page, context }) => {
  const cloud = new FakeCloud(liveNowMs);
  await installFakeSupabase(context, cloud);
  await importNotes(page, [note(1, "uno"), note(2, "due")]);
  await signIn(page);
  await page.getByRole("button", { name: "Controlla i dati" }).click();
  await expect(page.getByText("Dati trovati")).toBeVisible();

  await page.getByRole("button", { name: "Usa il cloud…" }).click();
  await expect(page.getByText("Confermi?")).toBeVisible();
  await expect(page).toHaveURL("/account/link");
  expect(await deviceRecords(page)).toBe(2);

  await page.goto("/account/link");
  await expect(page.getByText("Dati trovati")).toBeVisible();
  await page.getByRole("button", { name: "Usa il cloud…" }).click();
  await page.getByRole("button", { name: "Sì, usa il cloud" }).click();
  await expect(page).toHaveURL("/account");
  expect(await deviceRecords(page)).toBe(0);

  // The restore point is the way back.
  await page.goto("/account");
  await page.getByText("Annulla il collegamento", { exact: true }).click();
  await page.getByRole("button", { name: "Annulla l'ultima scelta" }).click();
  await page.getByRole("button", { name: "Sì, torna ai dati di prima" }).click();
  await expect(page.getByText("tornato ai dati di prima")).toBeVisible();
  expect(await deviceRecords(page)).toBe(2);
});

test("the indicator follows the network: offline, then safe again once the writes are sent", async ({ page, context }) => {
  const cloud = new FakeCloud(liveNowMs);
  const fake = await installFakeSupabase(context, cloud);
  await signIn(page);
  await page.getByRole("button", { name: "Controlla i dati" }).click();
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(indicator(page, "Dati al sicuro")).toBeVisible();

  // Open the screen while online (a full page load offline would need the service worker), then lose the network.
  await page.goto("/settings/restore");
  await expect(indicator(page, "Dati al sicuro")).toBeVisible();
  fake.offline = true;
  await context.setOffline(true);
  await page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: backupWith([note(1, "scritta offline")]) });
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fatto" })).toBeVisible();
  await expect(indicator(page, "Offline")).toBeVisible({ timeout: 15_000 });
  expect(cloud.all()).toHaveLength(0);

  fake.offline = false;
  await context.setOffline(false);
  await expect(indicator(page, "Dati al sicuro")).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => cloud.all().length).toBe(1);
});

test("the session and the link survive a reload; signing out keeps the data on the device", async ({ page, context }) => {
  const cloud = new FakeCloud(liveNowMs);
  await installFakeSupabase(context, cloud);
  await importNotes(page, [note(1, "uno")]);
  await signIn(page);
  await page.getByRole("button", { name: "Controlla i dati" }).click();
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(indicator(page, "Dati al sicuro")).toBeVisible();

  await page.reload();
  await expect(indicator(page, "Dati al sicuro")).toBeVisible();
  await page.getByRole("button", { name: "Esci" }).click();
  await expect(page.getByLabel("E-mail")).toBeVisible();
  await expect(indicator(page, "Non collegato")).toHaveCount(0);
  expect(await deviceRecords(page)).toBe(1);
});

test("a backup that is not valid is refused with a reason and changes nothing", async ({ page }) => {
  await importNotes(page, [note(1, "uno")]);
  await page.goto("/settings/restore");
  const damaged = backupWith([note(2, "due")]).toString().replace('"text":"due"', '"text":"altro"');
  await page.locator('input[type="file"]').setInputFiles({ name: "danneggiato.json", mimeType: "application/json", buffer: Buffer.from(damaged) });
  // The file is looked at before anything is offered (V1.6): refused with the reason, no merge/replace buttons, nothing written.
  await expect(page.getByText("modificato o danneggiato")).toBeVisible();
  await expect(page.getByRole("button", { name: "Unisci", exact: true })).toHaveCount(0);
  expect(await deviceRecords(page)).toBe(1);
  await page.goto("/settings");
  await page.getByText("Dati", { exact: true }).click();
  await page.getByText("Dati scartati perché non validi").click();
  await expect(page.getByText("File intero")).toBeVisible();
});

test("a file that is not a backup is recognised before anything is imported", async ({ page }) => {
  await page.goto("/settings/restore");
  await page.locator('input[type="file"]').setInputFiles({ name: "altro.json", mimeType: "application/json", buffer: Buffer.from('{"ciao":1}') });
  await expect(page.getByText("Questo non sembra un backup di Sinew")).toBeVisible();
  await expect(page.getByRole("button", { name: "Unisci", exact: true })).toHaveCount(0);
});

test("the new screens fit the width of the device and open closed sections closed", async ({ page, context }) => {
  await installFakeSupabase(context);
  for (const path of ["/account", "/settings", "/settings/restore"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(sideways, path).toBe(false);
    expect(await page.locator("details[open]").count(), path).toBe(0);
  }
});
