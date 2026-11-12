import { expect, test, type Page } from "@playwright/test";
import { pickDay } from "./support/pick-day";
import { ids, kitchenBackup } from "./support/kitchen-backup";

/*
  Screenshots of every screen for the design review, on synthetic data, in each palette. It runs only when E2E_SHOTS names
  a folder (E2E_PALETTES narrows the palettes), so the regular suite never pays for it:

    E2E_SHOTS=/path/to/folder E2E_PORT=4320 pnpm --filter @sinew/e2e test design-shots

  Two pictures per screen: the viewport (the glass bars over the content) and the full page.
*/
const DIR = process.env["E2E_SHOTS"];
const PALETTES = (process.env["E2E_PALETTES"] ?? "forest,minimal,vivid").split(",");
/** E2E_SCREENS narrows the screens by name (comma separated), for a review of one screen. */
const ONLY = process.env["E2E_SCREENS"]?.split(",");

const SCREENS: readonly (readonly [string, string])[] = [
  ["today", "/"],
  ["foods", "/foods"],
  ["food-new", "/foods/new"],
  ["food-edit", `/foods/${ids.eggs}`],
  ["recipes", "/recipes"],
  ["pantry", "/pantry"],
  ["pantry-food", `/pantry/${ids.pasta}`],
  ["shopping", "/shopping"],
  ["checkin", "/checkin"],
  ["progress", "/progress"],
  ["energy", "/energy"],
  ["profile", "/energy/profile"],
  ["more", "/more"],
  ["settings", "/settings"],
  ["account", "/account"],
  ["restore", "/settings/restore"],
  ["style", "/style"],
  ["go", "/go"],
];

function day(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function seed(page: Page): Promise<void> {
  await page.goto("/settings/restore");
  await page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: kitchenBackup({ withPlan: true, withPrices: true }) });
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fatto" })).toBeVisible();
  await page.goto("/checkin");
  for (const [offset, weight] of [[-13, "73"], [-10, "72,8"], [-8, "72,6"], [-6, "72,4"], [-3, "72,2"], [-1, "72"], [0, "72,2"]] as const) {
    await pickDay(page.getByRole("main"), day(offset));
    await page.getByLabel("Peso (kg)").fill(weight);
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await expect(page.getByText("Pesata salvata.")).toBeVisible();
  }
}

test("design screenshots of every screen", async ({ page }, info) => {
  test.skip(DIR === undefined, "set E2E_SHOTS to take the design screenshots");
  test.setTimeout(240_000);
  await seed(page);
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const [name, path] of SCREENS) {
      if (ONLY !== undefined && !ONLY.includes(name)) continue;
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForTimeout(250);
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      expect(sideways, `${name} scrolls sideways`).toBe(false);
      const file = `${DIR}/${info.project.name}-${palette}-${name}`;
      await page.screenshot({ path: `${file}.png` });
      await page.screenshot({ path: `${file}-full.png`, fullPage: true });
    }
  }
  // The other width of the side menu (compact on a desktop, expanded on a tablet), on one screen.
  if (info.project.name !== "phone" && ONLY === undefined) {
    await page.goto("/shopping");
    await page.getByRole("button", { name: "Menu laterale con le etichette" }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${DIR}/${info.project.name}-${PALETTES[PALETTES.length - 1] ?? "forest"}-shopping-other-menu.png` });
  }
});
