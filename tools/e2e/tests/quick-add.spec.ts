import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";

/*
  The ways in to a new food, at 390, 820 and 1440 px: «Add a food» and the one-tap «Scan a product» (the scanner) on the list, and the strip at the
  top of the editor (Photo or gallery, Fill in with AI). The typed code lives in the photo screen and the description in the
  AI sheet (see capture.spec and aifill.spec). Synthetic data only; no network is used.
*/

const SHOTS = process.env["QUICK_ADD_SHOTS"];
const STRIP = ["Foto o galleria", "Compila con AI"] as const;

async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sideways).toBeLessThanOrEqual(0);
}

test("the list has only «Add a food» and a one-tap «Scan a product», 44 px high, no grid of buttons", async ({ page }, info) => {
  await page.goto("/foods");
  const add = page.getByRole("link", { name: "Aggiungi alimento" });
  const photo = page.getByRole("link", { name: "Scansiona un prodotto", exact: true });
  for (const target of [add, photo]) {
    await expect(target).toBeVisible();
    expect((await target.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  for (const gone of ["Scansiona codice", "Foto con AI", "Manuale"]) await expect(page.getByRole("link", { name: gone })).toHaveCount(0);
  await expectNoSidewaysScroll(page);
  expect(await axeViolations(page)).toEqual([]);
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/list-${info.project.name}.png` });
  await photo.click();
  await expect(page).toHaveURL("/foods/photo");
  await page.goto("/foods");
  await add.click();
  await expect(page).toHaveURL("/foods/new");
});

test("the editor of a new food starts with one strip of two ways in: Photo or gallery and Fill in with AI, both 44 px high", async ({ page }, info) => {
  await page.goto("/foods/new");
  const strip = page.getByRole("region", { name: "Aggiungi alimento da" });
  await expect(strip).toBeVisible();
  const boxes = [];
  for (const name of STRIP) {
    const button = strip.getByRole("button", { name });
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(44);
    boxes.push(box);
  }
  // The strip comes before the first field; the two buttons are on one row and the same height.
  const name = await page.getByLabel("Nome", { exact: true }).boundingBox();
  expect((boxes[0]?.y ?? 0) + (boxes[0]?.height ?? 0)).toBeLessThanOrEqual(name?.y ?? 0);
  expect(Math.abs((boxes[0]?.y ?? 0) - (boxes[1]?.y ?? 99))).toBeLessThan(2);
  expect(Math.abs((boxes[0]?.height ?? 0) - (boxes[1]?.height ?? 99))).toBeLessThan(2);
  for (const gone of ["Scrivi il codice", "Descrivi con AI"]) await expect(strip.getByRole("button", { name: gone })).toHaveCount(0);
  await expectNoSidewaysScroll(page);
  expect(await axeViolations(page)).toEqual([]);
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/editor-${info.project.name}.png` });
  await strip.getByRole("button", { name: "Foto o galleria" }).click();
  await expect(page).toHaveURL("/foods/photo");
});

test("the editor of a stored food only offers what updates it", async ({ page }) => {
  await page.goto("/foods/new");
  await page.getByLabel("Nome", { exact: true }).fill("Riso finto");
  await page.getByLabel("Energia (kcal)").fill("350");
  await page.getByLabel("Proteine (g)").fill("7");
  await page.getByLabel("Carboidrati (g)").fill("78");
  await page.getByLabel("Grassi (g)", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Salvato «Riso finto»")).toBeVisible();
  await page.getByRole("link", { name: /Riso finto/ }).click();
  const strip = page.getByRole("region", { name: "Aggiorna da" });
  await expect(strip.getByRole("button", { name: "Foto o galleria" })).toBeVisible();
  await expect(strip.getByRole("button", { name: "Compila con AI" })).toBeVisible();
});

test("the strip works with the keyboard alone", async ({ page }) => {
  await page.goto("/foods/new");
  await page.getByRole("button", { name: "Foto o galleria" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/foods/photo");
});
