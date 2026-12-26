import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { dayAt, ids, kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, smallTargets } from "./support/page-checks";

/*
  The diary of one day (Meal Plan, day view), Today's goal bars and the weekly report's chart, on synthetic data worked out by hand:

    foods   100 kcal, 5 P, 10 C, 3 F per 100 g (kitchen-backup)
    today   pasta 1500 g -> 1500 kcal, 75 P, 150 C, 45 F (goal: kcal max 1200 -> over by 300; protein min 120 -> 45 to go)
    before  1000 g of pasta each on the three days before -> 1000 kcal a day

    E2E_SHOTS=/path/to/folder E2E_PORT=6060 pnpm --filter @sinew/e2e test day-diary --trace off
*/
const DIR = process.env["E2E_SHOTS"];
const PALETTES = (process.env["E2E_PALETTES"] ?? "forest,minimal,vivid").split(",");
const LIMITS_ID = "5e1f0000-0000-4000-8000-000000000002";
const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const eat = (n: number, offset: number, slot: string, grams: number) =>
  record("meal_log", uuid(n), { id: uuid(n), day: dayAt(offset), slot, ref: { kind: "food", foodId: ids.pasta, quantity: { amount: grams, unit: "g" } } });
const limits = record("nutrition_targets", LIMITS_ID, { kcal: { max: 1200 }, protein: { min: 120 } });
const rich = (): Buffer => kitchenBackup({ extra: [limits, eat(500, 0, "lunch", 1500), eat(501, -1, "lunch", 1000), eat(502, -2, "lunch", 1000), eat(503, -3, "lunch", 1000)] });

async function audit(page: Page, tag: string): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await page.waitForTimeout(300);
  expect(await noSidewaysScroll(page), `${tag}: scrolls sideways`).toBe(true);
  expect(await axeViolations(page), `${tag}: axe`).toEqual([]);
  expect(await smallTargets(page), `${tag}: small targets`).toEqual([]);
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${test.info().project.name}-${tag}.png` });
}

test("the day diary says what was eaten against the goals, in words, and turns to «over»", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, rich());
  await page.goto("/meals?view=day");
  const bars = page.getByRole("region", { name: "Obiettivi del giorno" });
  await expect(bars).toBeVisible();
  const energy = bars.getByRole("meter", { name: /^Energia: Oltre l'obiettivo di 300 kcal/ });
  await expect(energy).toHaveAttribute("aria-valuetext", /1\.?500 \/ 1\.?200 kcal/);
  // Energy is over: the word and the mark are there, not only the colour.
  await expect(bars.getByText("▲")).toHaveCount(1);
  await expect(bars.getByRole("meter", { name: /^Proteine: Mancano 45 g/ })).toBeVisible();
  // The goals carry no number twice: «1500» is the figure of energy once.
  await expect(bars.getByText(/1\.?500 \/ 1\.?200 kcal/)).toHaveCount(1);
  // Each meal has a one-tap «Aggiungi alimento» that opens the add sheet on that meal.
  await page.getByRole("link", { name: "Aggiungi alimento a Pranzo" }).click();
  await expect(page).toHaveURL(/sheet=add&slot=lunch|slot=lunch&sheet=add/);
  await page.goBack();
  await audit(page, "diary-rich");
});

test("the Dettagli view is a route and lists the extra nutrients only where the datum exists", async ({ page }) => {
  await importBackup(page, rich());
  await page.goto("/meals?view=day");
  await page.getByRole("radio", { name: "Dettagli" }).click();
  await expect(page).toHaveURL(/detail=1/);
  await expect(page.getByRole("heading", { name: "Altri nutrienti mangiati" })).toBeVisible();
  // The synthetic foods carry no fibre: unknown, never 0.
  await expect(page.locator("dt", { hasText: "Fibre" }).locator("xpath=following-sibling::dd")).toHaveText("–");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Altri nutrienti mangiati" })).toBeVisible();
  await audit(page, "diary-detail");
});

test("the header stays in view while the meals scroll (phone and tablet)", async ({ page }) => {
  test.skip(test.info().project.name === "desktop", "on a desktop the goals are a side column");
  await importBackup(page, rich());
  await page.goto("/meals?view=day");
  const bars = page.getByRole("region", { name: "Obiettivi del giorno" });
  await expect(bars).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(200);
  const box = await bars.boundingBox();
  expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
  expect(box?.y ?? 9999).toBeLessThan(200);
});

test("without goals it says «Nessun obiettivo» once and offers to set them; an empty day says it once", async ({ page }) => {
  await importBackup(page, kitchenBackup({ extra: [eat(510, 0, "lunch", 300)] }));
  await page.goto("/meals?view=day");
  const bars = page.getByRole("region", { name: "Obiettivi del giorno" });
  await expect(bars.getByText("Nessun obiettivo")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Imposta i limiti" })).toBeVisible();
  await audit(page, "diary-nogoals");
});

test("goals set and nothing eaten today: «Niente registrato» once, never four zeros", async ({ page }) => {
  await importBackup(page, kitchenBackup({ extra: [limits] }));
  await page.goto("/meals?view=day");
  await expect(page.getByRole("region", { name: "Obiettivi del giorno" }).getByText("Niente registrato")).toHaveCount(1);
  await audit(page, "diary-empty");
});

test("Today shows the goal bars and the week chart; the report has the energy chart, a table and the sentences", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, rich());
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Obiettivi del giorno" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Questa settimana" })).toBeVisible();
  await audit(page, "today-week");
  await page.goto("/report");
  await expect(page.getByRole("img", { name: "Energia mangiata per giorno, in kcal" }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "In breve" })).toBeVisible();
  await expect(page.getByText(/Hai mangiato in media/)).toBeVisible();
  await audit(page, "report-chart");
});

test("palettes: diary, Today and report in each palette", async ({ page }) => {
  test.skip(DIR === undefined, "pictures only when E2E_SHOTS names a folder");
  test.setTimeout(240_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, rich());
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const [name, path] of [["diary", "/meals?view=day"], ["today", "/"], ["report", "/report"]] as const) {
      await page.goto(path);
      await audit(page, `${palette}-${name}`);
    }
  }
});
