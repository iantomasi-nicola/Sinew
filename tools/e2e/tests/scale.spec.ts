import { openKey } from "./support/scale-key";
import { expect, test, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { advertise, fakeBluetooth, FRAME_250, FRAME_WEIGHT, KEY, MAC } from "./support/fake-bluetooth";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The S400 scale screen in the real browser. There is no radio here: `navigator.bluetooth` is replaced by a fake whose device
  plays SYNTHETIC packets (built with Node's own AES-CCM for an invented key and MAC, see the domain decoder tests). Nothing
  below is a real bind key, address or measurement.
*/

async function expectClean(page: Page): Promise<void> {
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
}

async function saveKey(page: Page): Promise<void> {
  await page.goto("/settings/scale");
  await page.getByLabel(/Chiave \(32/).fill(KEY);
  await page.getByLabel(/Indirizzo MAC/).fill(MAC);
  await page.getByRole("button", { name: "Salva la chiave" }).click();
  await openKey(page);
  await expect(page.getByText("Salvata (nascosta)")).toBeVisible();
}

test("key, listening, reading with provenance, one-tap save, persists after a reload and shows in the check-in", async ({ page, context }) => {
  const errors = watchErrors(page);
  await fakeBluetooth(page, "works");
  await page.goto("/settings/scale");
  await expect(page.getByRole("heading", { level: 1, name: "Bilancia" })).toBeVisible();
  await shot(page, "scale-no-key");
  await expectClean(page);

  await saveKey(page);
  await expect(page.locator("body")).not.toContainText(KEY);
  await page.getByRole("button", { name: "Cerca la bilancia" }).click();
  await expect(page.getByText(/In ascolto/)).toBeVisible();
  await shot(page, "scale-listening");

  await advertise(page, FRAME_WEIGHT);
  await expect(page.getByText("Misurato (bilancia)")).toBeVisible();
  await expect(page.getByText("70,3").first()).toBeVisible();
  await expect(page.getByText(/Per ora manca qualcosa/)).toBeVisible();
  await advertise(page, FRAME_250);
  await expect(page.getByText(/Peso e impedenza a due frequenze ricevuti/)).toBeVisible();
  await shot(page, "scale-reading");
  await expectClean(page);

  await page.getByRole("button", { name: "Salva il peso" }).click();
  await expect(page.getByText("Peso salvato nel check-in.")).toBeVisible();

  // After a reload the key is still on the device, the weight is in the check-in with its origin, and it works offline.
  await page.reload();
  await openKey(page);
  await expect(page.getByText("Salvata (nascosta)")).toBeVisible();
  await page.goto("/checkin");
  await expect(page.getByText("70,3").first()).toBeVisible();
  await expect(page.getByText("Bilancia", { exact: true }).first()).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/settings/scale");
  await openKey(page);
  await expect(page.getByText("Salvata (nascosta)")).toBeVisible();
  await page.goto("/checkin");
  await expect(page.getByText("70,3").first()).toBeVisible();
  await context.setOffline(false);
  expect(errors).toEqual([]);
});

test("delete the key from the device", async ({ page }) => {
  await fakeBluetooth(page, "works");
  await saveKey(page);
  await openKey(page);
  await page.getByRole("button", { name: "Cancella la chiave" }).click();
  await page.getByRole("button", { name: "Cancella", exact: true }).click();
  await expect(page.getByLabel(/Chiave \(32/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(/Chiave \(32/)).toBeVisible();
});

test("permission denied is said in words", async ({ page }) => {
  await fakeBluetooth(page, "denied");
  await saveKey(page);
  await page.getByRole("button", { name: "Cerca la bilancia" }).click();
  await expect(page.getByText(/Permesso Bluetooth negato/)).toBeVisible();
  await expectClean(page);
});

test("a browser without Web Bluetooth gets a message and no error", async ({ page }) => {
  const errors = watchErrors(page);
  await fakeBluetooth(page, "absent");
  await page.goto("/settings/scale");
  await expect(page.getByText(/non ha il Bluetooth sul web/)).toBeVisible();
  await shot(page, "scale-unsupported");
  await expectClean(page);
  expect(errors).toEqual([]);
});

test("Settings has the Scale section", async ({ page }) => {
  await page.goto("/settings");
  await page.getByText("Bilancia", { exact: true }).click();
  await page.getByRole("link", { name: "Apri la bilancia" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Bilancia" })).toBeVisible();
});

test("«Dove trovo la chiave?» opens to safe steps and warnings, clean on every width", async ({ page }) => {
  const errors = watchErrors(page);
  await fakeBluetooth(page, "works");
  await page.goto("/settings/scale");
  await page.getByText("Dove trovo la chiave?").click();
  await expect(page.getByText(/Mai estrattori online/)).toBeVisible();
  await shot(page, "scale-key-guide");
  await expectClean(page);
  expect(errors).toEqual([]);
});
