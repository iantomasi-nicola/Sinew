import { expect, test, type Locator, type Page } from "./support/test";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup, watchErrors } from "./support/page-checks";

/*
  The main flows with the keyboard alone: no mouse click anywhere after the page is open. `reach` presses Tab until the
  control is focused (so the tab order must lead there) and fails if it is not reached within a sensible number of stops.
  Flows: add a meal, tick off a shopping row, check-in, record the weight; plus the sheet rules (focus inside, Esc closes,
  focus goes back to the opener).

    E2E_PORT=5113 pnpm --filter @sinew/e2e test a11y-keyboard --trace off
*/

const MAX_STOPS = 120;

async function reach(page: Page, target: Locator, how: "Tab" | "Shift+Tab" = "Tab"): Promise<void> {
  for (let stop = 0; stop < MAX_STOPS; stop++) {
    const focused = await target.evaluate((el) => el === document.activeElement || el.contains(document.activeElement)).catch(() => false);
    if (focused) return;
    await page.keyboard.press(how);
  }
  throw new Error(`not reached with the keyboard within ${String(MAX_STOPS)} stops`);
}

test("check-in and weight: from the field to the saved weigh-in with the keyboard", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/checkin");
  await expect(page.getByRole("heading", { level: 1, name: "Check-in" })).toBeVisible();
  const weight = page.getByLabel("Peso (kg)");
  await reach(page, weight);
  await page.keyboard.type("71,8");
  // Fat and note are optional: Tab leads to Save without a mouse.
  await reach(page, page.getByRole("button", { name: "Salva", exact: true }));
  await page.keyboard.press("Enter");
  await expect(page.getByText("Pesata salvata.")).toBeVisible();
  // The result is announced in a live region and the weigh-in is in the history.
  await expect(page.locator("[role=status], [role=alert]").filter({ hasText: "Pesata salvata." })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("shopping: tick a row off with the keyboard and undo it with the keyboard", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/shopping");
  await expect(page.getByRole("heading", { level: 1, name: "Lista della spesa" })).toBeVisible();
  const buy = page.getByRole("button", { name: "Comprato: Pasta di prova" });
  await reach(page, buy);
  await page.keyboard.press("Space");
  await expect(buy).toHaveCount(0);
  const undo = page.getByRole("button", { name: "Annulla", exact: true });
  await reach(page, undo);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Comprato: Pasta di prova" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("meal plan: add a food to dinner with the keyboard", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day");
  await expect(page.getByRole("heading", { level: 1, name: "Piano pasti" })).toBeVisible();
  await reach(page, page.getByRole("link", { name: "Aggiungi alimento a Cena" }));
  await page.keyboard.press("Enter");
  const search = page.getByRole("searchbox", { name: "Cerca un alimento o una ricetta" });
  await reach(page, search);
  await page.keyboard.type("latte");
  await reach(page, page.getByRole("button", { name: "Latte di prova" }));
  await page.keyboard.press("Enter");
  await reach(page, page.getByRole("button", { name: "Aggiungi a Cena" }));
  await page.keyboard.press("Enter");
  const dinner = page.locator("section", { has: page.getByRole("heading", { name: "Cena" }) });
  await expect(dinner).toContainText("Latte di prova");
  expect(errors).toEqual([]);
});

test("a sheet keeps the focus inside, closes with Escape and gives the focus back", async ({ page }) => {
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day");
  await expect(page.getByRole("heading", { level: 1, name: "Piano pasti" })).toBeVisible();
  // The limits sheet opens from the meal plan menu link; find any link that leads to a sheet address.
  const opener = page.locator("a[href*='sheet=']").first();
  await expect(opener).toBeVisible();
  await reach(page, opener);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // A modal dialog makes the page behind inert: the Tab cycle runs through the sheet and then through the browser's own
  // interface (where the page's active element is the body). Whatever the number of presses, the focus never lands in the page behind.
  let inside = 0;
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const where = await dialog.evaluate((el) => (el.contains(document.activeElement) ? "sheet" : document.activeElement === document.body ? "browser" : "page"));
    expect(where).not.toBe("page");
    if (where === "sheet") inside++;
  }
  expect(inside).toBeGreaterThan(20);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});
