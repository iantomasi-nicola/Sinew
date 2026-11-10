import { expect, test, type Page } from "@playwright/test";
import { FAKE_BARCODE_JPEG, FAKE_CAMERA_ARGS, FAKE_FRONT_JPEG } from "./support/fake-camera";
import { addKey, installFakeAi, installFakeOff } from "./support/fake-capture";
import { ATHLETE, fakeIcu, KEY } from "./support/fake-icu";
import { kitchenBackup } from "./support/kitchen-backup";
import { legacyBackup } from "./support/legacy-backup";
import { importBackup } from "./support/page-checks";

/*
  Screenshots of the screens that came after the design pass (Meal Plan, intervals.icu, the import from Engine, scan, photo,
  review and the AI keys), on synthetic data, in each palette. Like design-shots.spec.ts it runs only when E2E_SHOTS names a
  folder, and it checks that nothing scrolls sideways:

    E2E_SHOTS=/path/to/folder E2E_PORT=4410 pnpm --filter @sinew/e2e test design-shots-integrations
*/
const DIR = process.env["E2E_SHOTS"];
const PALETTES = (process.env["E2E_PALETTES"] ?? "forest,minimal,vivid").split(",");

test.use({ launchOptions: { args: FAKE_CAMERA_ARGS } });

async function look(page: Page, name: string, palette: string, project: string): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(250);
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(sideways, `${name} scrolls sideways`).toBe(false);
  const file = `${DIR}/${project}-${palette}-${name}`;
  await page.screenshot({ path: `${file}.png` });
  await page.screenshot({ path: `${file}-full.png`, fullPage: true });
}

async function seed(page: Page): Promise<void> {
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
  await page.goto("/meals?view=day&sheet=targets");
  await page.getByRole("region", { name: "Energia (kcal)" }).getByRole("textbox", { name: "Massimo" }).fill("400");
  await page.getByRole("region", { name: "Proteine (g)" }).getByRole("textbox", { name: "Minimo" }).fill("30");
  await page.getByRole("button", { name: "Salva i limiti" }).click();
  await expect(page.getByText("Limiti salvati.")).toBeVisible();
  await page.goto("/intervals/connect");
  await page.getByLabel("ID atleta").fill(ATHLETE);
  await page.getByLabel("Chiave API").fill(KEY);
  await page.getByRole("button", { name: "Salva e collega" }).click();
  await expect(page.getByText(/Ultimo aggiornamento/)).toBeVisible();
}

test("design screenshots of the integrated screens", async ({ page, context }, info) => {
  test.skip(DIR === undefined, "set E2E_SHOTS to take the design screenshots");
  test.setTimeout(480_000);
  await fakeIcu(page);
  const ai = await installFakeAi(context);
  await installFakeOff(context, false);
  await seed(page);
  await addKey(page);
  const project = info.project.name;
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    const shoot = async (name: string, path: string): Promise<void> => {
      await page.goto(path);
      await look(page, name, palette, project);
    };

    await shoot("meals-day", "/meals?view=day");
    await shoot("meals-week", "/meals?view=week");
    await shoot("meals-add", "/meals?view=day&sheet=add&slot=dinner");
    await shoot("meals-daysheet", "/meals?view=week&sheet=day");
    await shoot("meals-targets", "/meals?view=day&sheet=targets");
    await page.goto("/meals?view=day");
    await page.getByRole("link", { name: /Uova di prova/ }).first().click();
    await look(page, "meals-item", palette, project);

    for (const [name, path] of [
      ["icu-hub", "/intervals"],
      ["icu-connect", "/intervals/connect"],
      ["icu-activities", "/intervals/activities"],
      ["icu-planned", "/intervals/planned"],
      ["icu-wellness", "/intervals/wellness"],
      ["icu-issues", "/intervals/issues"],
    ] as const) {
      await shoot(name, path);
    }

    await shoot("import-1-choose", "/import");
    await page.locator('input[type="file"]').setInputFiles({ name: "engine-backup.json", mimeType: "application/json", buffer: legacyBackup() });
    await expect(page).toHaveURL(/\/import\/preview$/);
    await look(page, "import-2-preview", palette, project);
    await page.getByRole("link", { name: "Continua" }).click();
    await look(page, "import-3-confirm", palette, project);
    await page.getByRole("button", { name: /^Importa \d+ record$/ }).click();
    await expect(page.getByRole("status").filter({ hasText: "Importazione completata" })).toBeVisible();
    await look(page, "import-4-report", palette, project);

    // The live fake camera reads the bar code by itself and the screen moves on: the camera refuses, photos come from the gallery.
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
    });
    await shoot("photo", "/foods/photo");
    await page.locator('input[data-testid="photo-gallery"]').setInputFiles([FAKE_FRONT_JPEG, FAKE_BARCODE_JPEG]);
    await expect(page.getByText("Open Food Facts non conosce questo codice")).toBeVisible();
    await look(page, "photo-ready", palette, project);
    await page.getByRole("button", { name: "Leggi l'etichetta con l'AI" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Controlla cosa ho letto" })).toBeVisible();
    await look(page, "review", palette, project);
    await shoot("settings", "/settings#ai-keys");
  }
  expect(ai.bodies.length).toBeGreaterThan(0);
});

test("design screenshots of the photo screen before and without the camera", async ({ page, context }, info) => {
  test.skip(DIR === undefined, "set E2E_SHOTS to take the design screenshots");
  await installFakeOff(context, true);
  // The camera never answers: the frame is on screen with «opening the camera».
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise(() => undefined);
  });
  for (const palette of PALETTES) {
    await page.goto("/foods/photo");
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await page.reload();
    await look(page, "scan-starting", palette, info.project.name);
  }
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
  });
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await page.goto("/foods/photo");
    await expect(page.getByText("Permesso per la fotocamera negato")).toBeVisible();
    await look(page, "scan-denied", palette, info.project.name);
  }
});
