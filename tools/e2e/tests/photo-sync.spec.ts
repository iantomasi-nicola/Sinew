import { expect, newDeviceContext, test, type Browser, type BrowserContext, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { ACCOUNT, installFakeSupabase, signInAndLink, type FakeSupabase } from "./support/fake-supabase";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The photos of one account on two devices (SNW-2113): two separate browser contexts over one fake Supabase project.
  The pictures are drawn inside the test and carry an invented GPS position in their EXIF; nothing real anywhere.
*/

const FOLDER = `food-photos/${ACCOUNT.id}/`;
const TILE = /(Fronte|Lato|Retro)$/;

/** A 600 x 800 JPEG of one colour with an EXIF block that names a place. */
async function picture(page: Page, colour: string): Promise<Buffer> {
  const base64 = await page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 800;
    const context = canvas.getContext("2d");
    if (context === null) return "";
    context.fillStyle = fill;
    context.fillRect(0, 0, 600, 800);
    return canvas.toDataURL("image/jpeg").split(",")[1] ?? "";
  }, colour);
  const jpeg = Buffer.from(base64, "base64");
  const exif = Buffer.from("Exif\0\0GPSLatitude=45.0000", "latin1");
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, exif.length + 2]), exif, jpeg.subarray(2)]);
}

async function addProgressPhoto(page: Page, colour: string): Promise<void> {
  await page.goto("/progress/photos?sheet=add");
  await page.getByRole("dialog").getByTestId("photo-gallery").setInputFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: await picture(page, colour) });
  await expect(page.getByRole("status").filter({ hasText: "Foto aggiunta" })).toBeVisible();
}

async function secondDevice(browser: Browser, first: FakeSupabase, page: Page): Promise<{ context: BrowserContext; page: Page; fake: FakeSupabase }> {
  const context = await newDeviceContext(browser, { viewport: page.viewportSize() });
  const fake = await installFakeSupabase(context, first.cloud, first.objects);
  return { context, page: await context.newPage(), fake };
}

const thumbnailsHere = (page: Page): Promise<number> =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open("sinew-photos");
        // Asked before the app has made its database: do not leave an empty one in its place.
        open.onupgradeneeded = () => open.transaction?.abort();
        open.onsuccess = () => {
          const db = open.result;
          const count = db.transaction("blobs").objectStore("blobs").count();
          count.onsuccess = () => {
            db.close();
            resolve(count.result);
          };
        };
        open.onerror = () => resolve(0);
      }),
  );

async function checkLayout(page: Page, name: string): Promise<void> {
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
  await shot(page, name);
}

test("a photo taken on one device is on the other without opening it, works there offline, and a deletion reaches both", async ({ page, context, browser }) => {
  test.slow();
  const errors = watchErrors(page);
  const phone = await installFakeSupabase(context);
  await signInAndLink(page);
  await addProgressPhoto(page, "#7a3b2e");
  await expect.poll(() => phone.objects.size).toBe(1);
  const [name, object] = [...phone.objects.entries()][0] ?? ["", undefined];
  expect(name).toMatch(new RegExp(`^${FOLDER}progress/[0-9a-f]{64}\\.(webp|jpg)$`));
  expect(object?.bytes.length).toBeLessThanOrEqual(262_144);
  expect(object?.bytes.includes("GPSLatitude")).toBe(false);
  expect(object?.bytes.includes("Exif")).toBe(false);
  await page.getByRole("link", { name: TILE }).click();
  await expect(page.getByRole("dialog").getByText("Al sicuro nel cloud")).toBeVisible();
  await checkLayout(page, "photo-sync-1-detail");

  // The picture can leave before its record (which waits a moment for more writes): the other device needs both.
  await expect.poll(() => phone.cloud.all().some((r) => r.collection === "progress_photos")).toBe(true);
  const other = await secondDevice(browser, phone, page);
  await signInAndLink(other.page);
  // The account page is still open: nobody has looked at the photo on this device.
  await expect.poll(() => thumbnailsHere(other.page)).toBe(1);
  await other.page.evaluate(() => navigator.serviceWorker.ready);
  await other.page.reload();
  await other.page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  other.fake.offline = true;
  await other.context.setOffline(true);
  await other.page.goto("/progress/photos");
  await expect(other.page.getByRole("link", { name: TILE }).locator('[data-state="image"]')).toBeVisible();
  await other.context.setOffline(false);
  other.fake.offline = false;

  await page.getByRole("dialog").getByRole("button", { name: "Elimina" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Elimina" }).last().click();
  await expect(page.getByText("Foto eliminata")).toBeVisible();
  await expect.poll(() => phone.cloud.all().some((r) => r.collection === "progress_photos" && r.deleted)).toBe(true);
  await other.page.reload();
  await expect(other.page.getByRole("heading", { name: "Ancora nessuna foto" })).toBeVisible();
  // The object itself waits for the grace period, so an undo finds it.
  expect(phone.objects.size).toBe(1);
  expect(errors).toEqual([]);
  await other.context.close();
});

test("nothing leaves before the device is linked; without room the photo stays here, and the app says so", async ({ page, context }) => {
  const fake = await installFakeSupabase(context);
  fake.quotaBytes = 1;
  await page.goto("/account");
  await page.getByLabel("E-mail").fill(ACCOUNT.email);
  await page.getByLabel("Password").fill(ACCOUNT.password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await expect(page.getByRole("button", { name: "Controlla i dati" })).toBeVisible();
  await addProgressPhoto(page, "#2e7a4a");
  await page.waitForTimeout(1_500);
  expect(fake.answered.filter((a) => a.includes("/storage/") || a.includes("photo_storage"))).toEqual([]);

  await page.goto("/account");
  await page.getByRole("button", { name: "Controlla i dati" }).click();
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page).toHaveURL("/account");
  await page.goto("/progress/photos");
  await expect(page.getByText(/Lo spazio per le foto nel cloud è finito\. Foto solo su questo dispositivo: 1\./)).toBeVisible();
  await expect(page.getByRole("link", { name: TILE }).locator('[data-state="image"]')).toBeVisible();
  expect(fake.objects.size).toBe(0);
  await checkLayout(page, "photo-sync-2-no-room");
  await page.getByRole("link", { name: TILE }).click();
  await expect(page.getByRole("dialog").getByText(/Solo su questo dispositivo/)).toBeVisible();

  fake.quotaBytes = 500_000_000;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => fake.objects.size).toBe(1);
  await expect(page.getByRole("dialog").getByText("Al sicuro nel cloud")).toBeVisible();
  await page.goto("/settings");
  await page.getByText("Dati", { exact: true }).click();
  await expect(page.locator("dt", { hasText: "Foto nel cloud" }).locator("+ dd")).toContainText("500 MB");
  await checkLayout(page, "photo-sync-3-settings");
});
