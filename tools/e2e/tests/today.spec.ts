import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { ids } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";
import { TODAY_WORKOUT, todayBackup } from "./support/today-backup";

/*
  Today in a real browser, on the kitchen week plus a weight series and a workout (support/today-backup.ts). Worked out by hand:
    planned today  2 eggs (120 kcal) + pasta al sugo for 2 (360 kcal) = 480 kcal, 24 P; limit energy max 400 -> 480 > 420: +80 kcal over
    eaten          nothing -> «not logged»; after the breakfast tap 120 kcal of 480, 6 P of 24
    weight         latest 80 kg (yesterday), mean of 81 and 80 = 80,5 kg over 2 weigh-ins
    shopping       pasta, sauce, eggs to buy (the milk is covered): 3 items, 1,20 + 1,50 + 1,80 = 4,50 euro
    pantry         2 eggs at home = 120 g; the breakfast takes them out: 0 g
*/

async function setLimit(page: Page): Promise<void> {
  await page.goto("/meals?view=day&sheet=targets");
  await page.getByRole("region", { name: "Energia (kcal)" }).getByRole("textbox", { name: "Massimo" }).fill("400");
  await page.getByRole("button", { name: "Salva i limiti" }).click();
  await expect(page.getByText("Limiti salvati.")).toBeVisible();
}

const part = (page: Page, name: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name, exact: true }) }).last();
/** The energy bar of the nutrition card (what was eaten against the goal); the macros are the other three bars. */
const energy = (page: Page) => part(page, "Alimentazione").locator('[data-key="kcal"]');

test("Today shows the real numbers, one tap marks the meal eaten (kcal and pantry follow), and it survives a reload and works offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  await importBackup(page, todayBackup());
  await setLimit(page);

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Oggi" })).toBeVisible();
  const meals = part(page, "Alimentazione");
  await expect(energy(page)).toContainText("– / 400 kcal");
  await expect(energy(page)).toContainText("Niente registrato");
  await expect(meals).toContainText("Pianificato 480 kcal");
  await expect(meals).toContainText("Sopra i limiti");
  await expect(part(page, "Prossimo pasto")).toContainText("Colazione");
  await expect(part(page, "Prossimo pasto")).toContainText("120 kcal");
  await expect(part(page, "Allenamento")).toContainText("Lungo di prova");
  await expect(part(page, "Allenamento")).toContainText("30 min");
  const weight = part(page, "Peso");
  await expect(weight).toContainText("80,5 kg");
  await expect(weight).toContainText("2 pesate");
  // The field holds yesterday's weight, ready to be confirmed in one tap.
  await expect(weight.getByLabel("Oggi (kg)")).toHaveValue("80,0");
  await expect(weight.getByRole("button", { name: "Conferma 80,0 kg" })).toBeVisible();
  await expect(part(page, "Spesa")).toContainText("3 voci");
  await expect(part(page, "Spesa")).toContainText("4,50");
  await expect(page.getByRole("heading", { level: 2, name: "Attività" })).toHaveCount(0);
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "today");

  // One tap: the breakfast is eaten, the kcal move and the next meal is lunch.
  await page.getByRole("button", { name: "Segna mangiato: Colazione" }).click();
  await expect(energy(page)).toContainText("120 / 400 kcal");
  await expect(meals).toContainText("Pianificato 480 kcal");
  await expect(meals.locator('[data-key="protein"]')).toContainText("6 g");
  await expect(part(page, "Prossimo pasto")).toContainText("Pranzo");
  await shot(page, "today-eaten");
  // The pantry gave the 2 eggs: 120 g were there, none are left.
  await page.goto(`/pantry/${ids.eggs}`);
  await expect(page.getByText("In casa").locator("+ dd")).toHaveText("0 g");

  // A reload keeps it.
  await page.goto("/");
  await expect(energy(page)).toContainText("120 / 400 kcal");
  await expect(part(page, "Prossimo pasto")).toContainText("Pranzo");

  // Offline: the screen opens from the installed app, and a second tap is saved on the device.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/");
  await expect(energy(page)).toContainText("120 / 400 kcal");
  await page.getByRole("button", { name: "Segna mangiato: Pranzo" }).click();
  await expect(energy(page)).toContainText("480 / 400 kcal");
  await expect(page.getByText("Tutto il piano di oggi è segnato")).toBeVisible();
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText("Tutto il piano di oggi è segnato")).toBeVisible();

  expect(errors.filter((e) => !e.includes("net::ERR_INTERNET_DISCONNECTED") && !e.includes("Failed to load resource"))).toEqual([]);
});

test("Annulla takes the tap back, and the workout opens Workout Live on the planned one", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/");
  await page.getByRole("button", { name: "Segna mangiato: Colazione" }).click();
  await expect(energy(page)).toContainText("120 kcal");
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(energy(page)).toContainText("– kcal");
  await expect(part(page, "Prossimo pasto")).toContainText("Colazione");

  await page.getByRole("link", { name: "Avvia: Lungo di prova" }).click();
  await expect(page).toHaveURL(`/workout?planned=${TODAY_WORKOUT}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("Lungo di prova").first()).toBeVisible();
});

test("without data Today still says what to do, and the weight invitation goes away once today is logged", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await expect(page.getByText("Niente in programma oggi")).toBeVisible();
  await expect(page.getByText("Nessun allenamento oggi")).toBeVisible();
  await expect(page.getByText(/Scrivi la prima pesata/)).toBeVisible();
  await expect(page.getByText("Niente da comprare")).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "today-empty");

  await page.getByLabel("Oggi (kg)").fill("79,5");
  await page.getByRole("button", { name: "Salva 79,5 kg", exact: true }).click();
  await expect(part(page, "Peso")).toContainText("Pesata di oggi salvata");
  await page.reload();
  await expect(part(page, "Peso")).toContainText("79,5 kg");
  await expect(part(page, "Peso")).toContainText("Pesata di oggi");
  await expect(part(page, "Peso").getByLabel("Oggi (kg)")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the keyboard reaches the tap on the next meal", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/");
  const button = page.getByRole("button", { name: "Segna mangiato: Colazione" });
  await expect(button).toBeVisible();
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(energy(page)).toContainText("120 kcal");
});

test("every palette: pictures of Today", async ({ page }, info) => {
  const dir = process.env["E2E_SHOTS"];
  const palettes = (process.env["E2E_PALETTES"] ?? "").split(",").filter((p) => p !== "");
  test.skip(dir === undefined || palettes.length === 0, "set E2E_SHOTS and E2E_PALETTES to take the palette pictures");
  test.setTimeout(120_000);
  await importBackup(page, todayBackup());
  await setLimit(page);
  for (const palette of palettes) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await page.goto("/");
    await expect(part(page, "Spesa")).toContainText("4,50");
    await page.screenshot({ path: `${dir ?? "."}/${info.project.name}-${palette}-today.png`, fullPage: true });
  }
});
