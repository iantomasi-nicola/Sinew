import { readFile } from "node:fs/promises";
import { expect, newDeviceContext, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { layoutProblems } from "./support/layout-checks";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Settings › Keys in a protected file (SNW-2003), in a real browser, on a synthetic key:
  the file is encrypted (the key is not in it), opens on another device with the passphrase, and refuses a wrong
  passphrase or a file that is not a keys file with words the person understands and nothing changed.
*/
const KEY = "synthetic-usda-key-0123456789abcdef";
const PASSPHRASE = "correct horse battery";

async function saveUsdaKey(page: Page): Promise<void> {
  await page.goto("/settings");
  await page.locator("summary", { hasText: "Chiavi AI" }).click();
  await page.getByRole("textbox", { name: "Chiave USDA" }).fill(KEY);
  await page.getByRole("button", { name: "Memorizza la chiave USDA" }).click();
  await expect(page.getByText("Chiave salvata su questo dispositivo.")).toBeVisible();
}

async function look(page: Page, name: string): Promise<void> {
  // The floating bottom bar is glass: a filled button scrolled under it changes the contrast axe reads. Measure from the bottom, where the page ends above it.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(500);
  const where = `${test.info().project.name} ${name}`;
  expect(await noSidewaysScroll(page), `${where} scroll`).toBe(true);
  expect(await smallTargets(page), `${where} targets`).toEqual([]);
  expect(await axeViolations(page), `${where} axe`).toEqual([]);
  expect(await layoutProblems(page, { typeScale: false }), `${where} layout`).toEqual([]);
  await shot(page, name);
}

test("keys leave encrypted, come back on another device with the passphrase, and errors are in plain words", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  await saveUsdaKey(page);

  await page.goto("/settings/keys");
  await expect(page.getByRole("heading", { level: 1, name: "Chiavi su un file protetto" })).toBeVisible();
  await expect(page.getByText("Chiavi su questo dispositivo")).toBeVisible();
  await look(page, "keys-start");

  // A short passphrase and a mismatch are refused before anything is made.
  await page.getByLabel("Frase segreta", { exact: true }).fill("corta");
  await page.getByLabel("Ripeti la frase segreta").fill("corta");
  await page.getByRole("button", { name: "Salva file cifrato" }).click();
  await expect(page.getByText("almeno 8 caratteri", { exact: false }).first()).toBeVisible();
  await page.getByLabel("Frase segreta", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("Ripeti la frase segreta").fill(`${PASSPHRASE}!`);
  await page.getByRole("button", { name: "Salva file cifrato" }).click();
  await expect(page.getByText("Le due frasi non coincidono.")).toBeVisible();
  await look(page, "keys-mismatch");

  await page.getByLabel("Ripeti la frase segreta").fill(PASSPHRASE);
  const [saved] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Salva file cifrato" }).click()]);
  const path = await saved.path();
  const text = await readFile(path, "utf8");
  expect(text).not.toContain(KEY);
  expect(JSON.parse(text).format).toBe("sinew-secrets");
  await expect(page.getByText("File salvato.", { exact: false })).toBeVisible();
  // The passphrase does not stay in the page.
  await expect(page.getByLabel("Frase segreta", { exact: true })).toHaveValue("");
  await look(page, "keys-saved");

  // Another device: nothing there; the wrong passphrase changes nothing; the right one brings the key.
  const other = await newDeviceContext(browser, { locale: "it-IT", viewport: page.viewportSize() });
  const second = await other.newPage();
  await second.goto("/settings/keys");
  await expect(second.getByText("Non ci sono chiavi da salvare su questo dispositivo.")).toBeVisible();
  await second.locator('input[type="file"]').setInputFiles({ name: "chiavi.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await second.getByLabel("Frase segreta del file").fill("sbagliata sbagliata");
  await second.getByRole("button", { name: "Ripristina chiavi" }).click();
  await expect(second.getByText("Frase segreta sbagliata", { exact: false })).toBeVisible();
  await expect(second.getByText("Chiavi su questo dispositivo").locator("..")).toContainText("0");
  // The detail for support is there, but folded.
  await expect(second.getByText("wrong-passphrase-or-tampered")).toBeHidden();
  await second.locator("summary", { hasText: "Dettaglio per l'assistenza" }).click();
  await expect(second.getByText("wrong-passphrase-or-tampered")).toBeVisible();
  await look(second, "keys-wrong");

  await second.getByLabel("Frase segreta del file").fill(PASSPHRASE);
  await second.getByRole("button", { name: "Ripristina chiavi" }).click();
  await expect(second.getByText("Chiavi ripristinate: 1", { exact: false })).toBeVisible();
  await look(second, "keys-restored");

  // A file that is not a keys file.
  await second.locator('input[type="file"]').setInputFiles({ name: "altro.json", mimeType: "application/json", buffer: Buffer.from('{"a":1}') });
  await second.getByLabel("Frase segreta del file").fill(PASSPHRASE);
  await second.getByRole("button", { name: "Ripristina chiavi" }).click();
  await expect(second.getByText("non è un salvataggio di chiavi di Sinew", { exact: false })).toBeVisible();
  await other.close();
  expect(errors).toEqual([]);
});
