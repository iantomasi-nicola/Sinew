import { expect, test, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The S400 scale screen in the real browser. There is no radio here: `navigator.bluetooth` is replaced by a fake whose device
  plays SYNTHETIC packets (built with Node's own AES-CCM for an invented key and MAC, see the domain decoder tests). Nothing
  below is a real bind key, address or measurement.
*/

const KEY = "00112233445566778899aabbccddeeff";
const MAC = "A4:C1:38:11:22:33";
const FRAME_WEIGHT = [0x48, 0x58, 0x0e, 0x4b, 0x07, 0x90, 0x5f, 0x5b, 0x59, 0xc4, 0xa5, 0x41, 0x9d, 0x01, 0x82, 0x93, 0x49, 0x01, 0x00, 0x00, 0x44, 0x45, 0x41, 0x12];
const FRAME_250 = [0x48, 0x58, 0x0e, 0x4b, 0x08, 0x76, 0xc4, 0xc9, 0x7e, 0x42, 0xd3, 0x77, 0x7b, 0xcc, 0xb6, 0x29, 0x92, 0x00, 0x00, 0x00, 0x29, 0xcb, 0x26, 0x9a];

type Mode = "works" | "denied" | "absent";

async function fakeBluetooth(page: Page, mode: Mode): Promise<void> {
  await page.addInitScript((m) => {
    if (m === "absent") {
      Object.defineProperty(navigator, "bluetooth", { value: undefined, configurable: true });
      return;
    }
    const device = new EventTarget() as EventTarget & { watchAdvertisements: () => Promise<void> };
    device.watchAdvertisements = () => Promise.resolve();
    (window as unknown as { __advertise: (bytes: number[]) => void }).__advertise = (bytes) => {
      const buffer = new Uint8Array(bytes).buffer;
      const event = Object.assign(new Event("advertisementreceived"), { serviceData: new Map([["0000fe95-0000-1000-8000-00805f9b34fb", new DataView(buffer)]]) });
      device.dispatchEvent(event);
    };
    Object.defineProperty(navigator, "bluetooth", {
      configurable: true,
      value: { requestDevice: () => (m === "denied" ? Promise.reject(new DOMException("blocked", "NotAllowedError")) : Promise.resolve(device)) },
    });
  }, mode);
}

const advertise = (page: Page, bytes: number[]) => page.evaluate((b) => (window as unknown as { __advertise: (x: number[]) => void }).__advertise(b), bytes);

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
  await expect(page.getByText("Salvata (nascosta)")).toBeVisible();
  await page.goto("/checkin");
  await expect(page.getByText("70,3").first()).toBeVisible();
  await expect(page.getByText("Bilancia", { exact: true }).first()).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/settings/scale");
  await expect(page.getByText("Salvata (nascosta)")).toBeVisible();
  await page.goto("/checkin");
  await expect(page.getByText("70,3").first()).toBeVisible();
  await context.setOffline(false);
  expect(errors).toEqual([]);
});

test("delete the key from the device", async ({ page }) => {
  await fakeBluetooth(page, "works");
  await saveKey(page);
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
