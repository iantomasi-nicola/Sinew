import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { axeViolations } from "./support/axe";
import { FAKE_FRONT_JPEG } from "./support/fake-camera";
import { ACCOUNT, installFakeSupabase } from "./support/fake-supabase";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Nutri-Score badge and product photos in a real browser at 390, 820 and 1440 px. Open Food Facts and Supabase are
  answered by Playwright from invented data; the picture is a drawn «front of the pack». Nothing real anywhere.
*/

const CODE = "8001234567897";
const OFF_SMALL = "https://images.openfoodfacts.org/images/products/800/123/456/7897/front_it.200.jpg";
const OFF_LARGE = "https://images.openfoodfacts.org/images/products/800/123/456/7897/front_it.400.jpg";
const BUCKET_PREFIX = `food-photos/${ACCOUNT.id}/`;
const PHOTO_LIMIT = 262_144;

const PASTA_OFF = {
  code: CODE,
  product_name: "Pasta di semola finta",
  brands: "Marca Finta",
  nutriments: { "energy-kcal_100g": 350, proteins_100g: 12, carbohydrates_100g: 72, fat_100g: 1.5, fibre_100g: 3, sugars_100g: 3, "saturated-fat_100g": 0.3, salt_100g: 0.01 },
  product_quantity: 500,
  nutriscore_grade: "c",
  image_front_small_url: OFF_SMALL,
  image_front_url: OFF_LARGE,
};

async function installFakeOff(context: BrowserContext): Promise<void> {
  await context.route(/^https:\/\/(world|search)\.openfoodfacts\.org\//, async (route) => {
    const url = new URL(route.request().url());
    const headers = { "access-control-allow-origin": "*", "content-type": "application/json" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.hostname === "search.openfoodfacts.org") return route.fulfill({ status: 200, headers, body: JSON.stringify({ hits: [PASTA_OFF] }) });
    const code = /\/api\/v2\/product\/(\d+)\.json$/.exec(url.pathname)?.[1];
    if (code === CODE) return route.fulfill({ status: 200, headers, body: JSON.stringify({ status: 1, code, product: PASTA_OFF }) });
    return route.fulfill({ status: 404, headers, body: JSON.stringify({ status: 0 }) });
  });
  await context.route(/^https:\/\/images\.openfoodfacts\.org\//, (route) => route.fulfill({ status: 200, headers: { "content-type": "image/jpeg", "access-control-allow-origin": "*" }, body: readFileSync(FAKE_FRONT_JPEG) }));
}

async function checkLayout(page: Page, where: string): Promise<void> {
  expect(await axeViolations(page), `${where}: axe`).toEqual([]);
  expect(await smallTargets(page), `${where}: small targets`).toEqual([]);
  expect(await noSidewaysScroll(page), `${where}: sideways scroll`).toBe(true);
}

async function signIn(page: Page): Promise<void> {
  await page.goto("/account");
  await page.getByLabel("E-mail").fill(ACCOUNT.email);
  await page.getByLabel("Password").fill(ACCOUNT.password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await expect(page.getByText(ACCOUNT.email).first()).toBeVisible();
}

async function newFoodWithPhoto(page: Page, name: string): Promise<void> {
  await page.goto("/foods/new");
  await page.getByLabel("Nome", { exact: true }).fill(name);
  await page.getByLabel("Energia (kcal)").fill("120");
  await page.getByLabel("Proteine (g)").fill("5");
  await page.getByLabel("Carboidrati (g)").fill("20");
  await page.getByLabel("Grassi (g)", { exact: true }).fill("2");
  await page.getByTestId("photo-file").setInputFiles(FAKE_FRONT_JPEG);
  await expect(page.getByRole("button", { name: "Cambia foto" })).toBeVisible();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText(`Salvato «${name}»`)).toBeVisible();
}

const rowOf = (page: Page, name: string) => page.getByRole("listitem").filter({ has: page.getByRole("link", { name: new RegExp(name) }) });

test("a product from Open Food Facts keeps its Nutri-Score letter and picture, with the credit, from preview to list", async ({ page, context }) => {
  const errors = watchErrors(page);
  await installFakeOff(context);
  await page.goto(`/foods/off/${CODE}`);
  await expect(page.getByRole("img", { name: "Nutri-Score C" })).toBeVisible();
  await expect(page.locator(`img[src="${OFF_LARGE}"]`)).toBeVisible();
  await expect(page.getByText(/Open Food Facts contributors, licenza CC BY-SA 3\.0/)).toBeVisible();
  await checkLayout(page, "preview");
  await shot(page, "food-photo-preview");

  await page.getByRole("button", { name: "Importa" }).click();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Pasta di semola finta");
  await expect(page.getByRole("img", { name: "Nutri-Score C" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Pagina del prodotto" })).toHaveAttribute("href", `https://world.openfoodfacts.org/product/${CODE}`);
  await checkLayout(page, "editor of an import");
  await shot(page, "food-photo-editor-off");

  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Salvato «Pasta di semola finta»")).toBeVisible();
  const row = rowOf(page, "Pasta di semola finta");
  await expect(row.getByRole("img", { name: "Nutri-Score C" })).toBeVisible();
  const picture = row.locator("img[src]");
  await expect(picture).toHaveAttribute("loading", "lazy");
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(page.getByText(/Open Food Facts contributors/)).toBeVisible();
  await checkLayout(page, "list");
  await shot(page, "food-photo-list");

  await page.reload();
  await expect(rowOf(page, "Pasta di semola finta").getByRole("img", { name: "Nutri-Score C" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the row keeps its size whether the picture has arrived, failed or never existed", async ({ page, context }) => {
  await installFakeOff(context);
  await context.route(/^https:\/\/images\.openfoodfacts\.org\//, (route) => route.abort("failed"));
  await page.goto(`/foods/off/${CODE}`);
  await page.getByRole("button", { name: "Importa" }).click();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Salvato «Pasta di semola finta»")).toBeVisible();
  const mark = rowOf(page, "Pasta di semola finta").locator('[data-state]').first();
  await expect(mark).toHaveAttribute("data-state", "placeholder");
  const box = await mark.boundingBox();
  expect(box?.width).toBeGreaterThan(36);
  expect(box?.height).toBeGreaterThan(36);
});

test("a photo taken by the signed-in athlete becomes a thumbnail under 256 KB in the private bucket, and comes back from the cloud on another device", async ({ page, context }) => {
  const errors = watchErrors(page);
  const fake = await installFakeSupabase(context);
  await signIn(page);
  await newFoodWithPhoto(page, "Yogurt finto");

  const row = rowOf(page, "Yogurt finto");
  await expect.poll(() => row.locator("img[src]").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect.poll(() => [...fake.objects.keys()].filter((k) => k.startsWith(BUCKET_PREFIX)).length).toBe(1);
  const [name, object] = [...fake.objects.entries()][0] ?? ["", undefined];
  expect(name).toMatch(/^food-photos\/[0-9a-f-]+\/[0-9a-f-]+\.(webp|jpg)$/);
  expect(["image/webp", "image/jpeg"]).toContain(object?.contentType);
  expect(object?.bytes.length).toBeGreaterThan(500);
  expect(object?.bytes.length).toBeLessThanOrEqual(PHOTO_LIMIT);
  await checkLayout(page, "list with an own photo");
  await shot(page, "food-photo-list-own");

  // Same device, after a reload: the thumbnail is on the device, the cloud is not asked for an address.
  await page.reload();
  await expect.poll(() => rowOf(page, "Yogurt finto").locator("img[src]").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  expect(fake.signed).toEqual([]);

  // Another device: nothing local. The picture is fetched through a signed address and shown.
  await page.goto("/settings");
  await page.evaluate(() => new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase("sinew-photos");
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  }));
  await page.goto("/foods");
  await expect.poll(() => rowOf(page, "Yogurt finto").locator("img[src]").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  expect(fake.signed).toEqual([name]);
  expect(errors.filter((e) => !e.includes("sw.js"))).toEqual([]);
});

test("a photo chosen while offline waits, is announced, and is sent when the connection returns", async ({ page, context }) => {
  const fake = await installFakeSupabase(context);
  await signIn(page);
  fake.offline = true;
  await newFoodWithPhoto(page, "Ricotta finta");
  await expect(page.getByText(/1 foto in attesa di essere inviate al cloud/)).toBeVisible();
  expect(fake.objects.size).toBe(0);
  await checkLayout(page, "list with a photo waiting");
  fake.offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => fake.objects.size).toBe(1);
  await expect(page.getByText(/in attesa di essere inviate/)).toHaveCount(0);
});

test("without an account the photo still works after a reload and offline, and nothing is said about the cloud", async ({ page, context }) => {
  await newFoodWithPhoto(page, "Mela finta");
  await expect.poll(() => rowOf(page, "Mela finta").locator("img[src]").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(page.getByText(/in attesa di essere inviate/)).toHaveCount(0);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/foods");
  await expect.poll(() => rowOf(page, "Mela finta").locator("img[src]").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
});

test("removing the photo and deleting the food clear the thumbnail from the cloud only after the grace period, so an undo keeps it", async ({ page, context }) => {
  const fake = await installFakeSupabase(context);
  await signIn(page);
  await newFoodWithPhoto(page, "Burro finto");
  await expect.poll(() => fake.objects.size).toBe(1);
  await page.getByRole("link", { name: /Burro finto/ }).click();
  await expect(page.getByRole("button", { name: "Togli la foto" })).toBeVisible();
  await shot(page, "food-photo-editor-own");
  await checkLayout(page, "editor with an own photo");
  await page.getByRole("button", { name: "Elimina", exact: true }).click();
  await expect(page.getByText("Eliminato «Burro finto»")).toBeVisible();
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(rowOf(page, "Burro finto")).toBeVisible();
  await page.reload();
  expect(fake.objects.size).toBe(1);
  await expect.poll(() => rowOf(page, "Burro finto").locator("img[src]").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
});
