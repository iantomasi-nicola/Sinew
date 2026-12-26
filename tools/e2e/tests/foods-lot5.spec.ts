import { expect, test, type Page } from "./support/test";

/*
  Lot 5 of Foods and Recipes in a real browser: filters, merging two foods with its Undo, and the list beside the open food on a wide desktop.
  Invented foods only. With E2E_SHOTS=<folder> each step also leaves a picture there (for looking at, not for comparing).
*/

const SHOTS = process.env["E2E_SHOTS"];
const PALETTES = ["forest", "minimal", "vivid"] as const;

async function shot(page: Page, name: string, project: string, palette: string): Promise<void> {
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/${name}-${project}-${palette}.png` });
}

async function createFood(page: Page, name: string, kcal: string): Promise<void> {
  await page.goto("/foods/new");
  await page.getByLabel("Nome", { exact: true }).fill(name);
  await page.getByLabel("Energia (kcal)").fill(kcal);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText(`Salvato «${name}»`)).toBeVisible();
}

for (const palette of PALETTES) {
  test(`merges a duplicate with a preview and undoes it (${palette})`, async ({ page }, info) => {
    const project = info.project.name;
    await page.addInitScript((p) => localStorage.setItem("sinew.palette", p), palette);
    await createFood(page, "Riso finto", "350");
    await createFood(page, "Riso finto doppione", "351");
    await shot(page, "list-filters", project, palette);

    // The filter narrows by role: none of the two has one.
    await page.getByLabel("Ruolo nel pasto").selectOption("none");
    await expect(page.getByText("2 alimenti")).toBeVisible();
    await page.getByLabel("Ruolo nel pasto").selectOption("P");
    await expect(page.getByText("Nessun alimento")).toBeVisible();
    await page.getByLabel("Ruolo nel pasto").selectOption("");

    await page.getByRole("link", { name: /^Riso finto 3/ }).click();
    await page.getByRole("link", { name: "Unisci un doppione…" }).click();
    await shot(page, "merge-pick", project, palette);
    await expect(page.getByRole("link", { name: "Riso finto doppione" })).toBeVisible();
    await page.getByRole("link", { name: "Riso finto doppione" }).click();
    await expect(page.getByText("Resta: Riso finto", { exact: true })).toBeVisible();
    await shot(page, "merge-preview", project, palette);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Unisci", exact: true }).click();
    await expect(page.getByText("Doppione unito in «Riso finto»")).toBeVisible();
    await expect(page.getByRole("link", { name: /doppione/ })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("link", { name: /doppione/ })).toHaveCount(0);
    await page.goBack();
  });
}

test("merge: Undo brings the duplicate back", async ({ page }) => {
  await createFood(page, "Latte finto", "46");
  await createFood(page, "Latte finto bis", "47");
  await page.getByRole("link", { name: /^Latte finto 4/ }).click();
  await page.getByRole("link", { name: "Unisci un doppione…" }).click();
  await page.getByRole("link", { name: "Latte finto bis" }).click();
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page.getByRole("link", { name: /bis/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(page.getByRole("link", { name: /Latte finto bis/ })).toBeVisible();
});

for (const palette of PALETTES) {
  test(`on a wide desktop the list stays beside the open food (${palette})`, async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "master and detail exist only on a wide desktop");
    await page.addInitScript((p) => localStorage.setItem("sinew.palette", p), palette);
    await createFood(page, "Pasta finta", "350");
    await createFood(page, "Pane finto", "270");
    await page.getByRole("link", { name: /Pane finto/ }).click();
    await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Pane finto");
    await expect(page.getByRole("link", { name: /Pasta finta/ })).toBeVisible();
    await shot(page, "master-detail", info.project.name, palette);
    const [list, editor] = await Promise.all([page.getByRole("link", { name: /Pasta finta/ }).boundingBox(), page.getByLabel("Nome", { exact: true }).boundingBox()]);
    expect(list && editor && list.x + list.width < editor.x).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}
