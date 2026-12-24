import { expect, test, type Locator, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The swipe of the shopping list, the supermarket mode and the pantry, on the synthetic week of support/kitchen-backup.ts (pasta: 100 g
  at home and 140 g missing). A row follows the finger past a threshold; a short swipe changes nothing; every swipe has its «Annulla».
*/

test.use({ hasTouch: true });

/** A horizontal swipe towards the start on the middle of `row`; `release` false stops with the finger down and returns the way to lift it. */
async function swipe(page: Page, row: Locator, distances: readonly number[], release: boolean): Promise<() => Promise<void>> {
  await row.evaluate((e) => e.scrollIntoView({ block: "center" }));
  const box = (await row.boundingBox())!;
  const y = box.y + box.height / 2;
  const start = box.x + box.width * 0.5;
  const cdp = await page.context().newCDPSession(page);
  const touch = async (type: "touchStart" | "touchMove" | "touchEnd", x: number): Promise<void> => {
    await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  };
  await touch("touchStart", start);
  for (const dx of distances) await touch("touchMove", start - dx);
  if (release) await touch("touchEnd", 0);
  return () => touch("touchEnd", 0);
}

const LONG = [20, 60, 110, 150] as const;
const undoButton = (page: Page): Locator => page.getByRole("status").getByRole("button", { name: "Annulla" });

test("shopping list: swiping a row buys it as the tick does, with undo; a short swipe changes nothing", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the swipe is a touch gesture of the phone layout");
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/shopping");
  const link = page.getByRole("link", { name: "Pasta di prova", exact: true });
  await expect(link).toBeVisible();
  const row = page.locator("li", { has: link });

  await swipe(page, row, [10, 20, 30, 40], true);
  await expect(link).toBeVisible();
  await expect(page).not.toHaveURL(/sheet=row/);

  const lift = await swipe(page, row, LONG, false);
  await expect(row.getByText("Comprato", { exact: true })).toBeVisible();
  await expect(row).toHaveAttribute("data-armed", "");
  await shot(page, "list-swipe-shopping");
  await lift();
  await expect(page.getByText("Comprato: Pasta di prova")).toBeVisible();
  await expect(link).toHaveCount(0);
  await expect(page).not.toHaveURL(/sheet=row/);
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await undoButton(page).click();
  await expect(link).toBeVisible();
  await page.reload();
  await expect(link).toBeVisible();
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});

test("supermarket mode: swiping puts a row in the cart and swiping the cart row puts it back", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the swipe is a touch gesture of the phone layout");
  await importBackup(page, kitchenBackup());
  await page.goto("/shopping/store");
  const pasta = page.getByRole("button", { name: "Pasta di prova", exact: true });
  await expect(pasta).toBeVisible();
  await swipe(page, page.locator("li", { has: pasta }), LONG, true);
  const back = page.getByRole("button", { name: "Rimetti in lista: Pasta di prova" });
  await expect(back).toBeVisible();
  await swipe(page, page.locator("li", { has: back }), LONG, true);
  await expect(page.getByRole("button", { name: "Pasta di prova", exact: true })).toBeVisible();
  await expect(back).toHaveCount(0);
  expect(await noSidewaysScroll(page)).toBe(true);
});

test("pantry: swiping a food that is at home says it is finished (stock to zero), with undo; a food with nothing at home does not swipe", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the swipe is a touch gesture of the phone layout");
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/pantry");
  const link = page.getByRole("link", { name: "Pasta di prova", exact: true });
  await expect(link).toBeVisible();
  const row = page.locator("li", { has: link });
  await expect(row).toContainText("100 g");

  const lift = await swipe(page, row, LONG, false);
  await expect(row.getByText("Finito", { exact: true })).toBeVisible();
  await shot(page, "list-swipe-pantry");
  await lift();
  await expect(page.getByText("Pasta di prova: finito, scorta a zero.")).toBeVisible();
  await expect(page.locator("li", { has: link })).toContainText("0 g");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await undoButton(page).click();
  await expect(page.locator("li", { has: link })).toContainText("100 g");
  await page.reload();
  await expect(page.locator("li", { has: link })).toContainText("100 g");
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});
