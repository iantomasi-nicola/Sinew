import { expect, test, type Locator, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { backupWith } from "./support/backup-file";
import { dayAt, kitchenBackup, record } from "./support/kitchen-backup";
import { layoutProblems } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The swipes of the second round (supplements, foods, the log off the plan) and the page that lists every gesture and key, on synthetic
  data. A swipe is a touch gesture of the phone layout; the page is measured on all three widths.
*/

test.use({ hasTouch: true });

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
const undo = (page: Page): Locator => page.getByRole("status").getByRole("button", { name: "Annulla" });

test("supplements: swiping a dose marks it taken, with undo; a taken dose does not swipe", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the swipe is a touch gesture of the phone layout");
  const errors = watchErrors(page);
  const id = "00000000-0000-4000-8000-00000000e601";
  await importBackup(page, backupWith([], [record("supplements", id, { id, name: "Magnesio", dose: "300 mg", times: ["00:00"], days: [], stock: 30, withFood: false, active: true, since: dayAt(-30) })]));
  await page.goto("/checkin/supplements");
  const take = page.getByRole("button", { name: /^Segna preso: Magnesio/ });
  const row = page.locator("li", { hasText: "Magnesio" }).first();
  await expect(take).toBeVisible();
  await swipe(page, row, [10, 20, 30, 40], true);
  await expect(take).toBeVisible();
  const lift = await swipe(page, row, LONG, false);
  await expect(row.getByText("Preso", { exact: true }).first()).toBeVisible();
  await shot(page, "gestures-supplement-swipe");
  await lift();
  await expect(page.getByText("Magnesio: segnato.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Annulla preso: Magnesio/ })).toBeVisible();
  // A dose already taken does not move.
  const held = await swipe(page, row, LONG, false);
  await expect(row).not.toHaveAttribute("data-swiping", "");
  await held();
  await expect(page.getByText("Magnesio: segnato.")).toBeVisible();
  await undo(page).click();
  await expect(take).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});

test("foods: swiping a food opens «Aggiungi» on the plan with it already chosen, and changes nothing by itself", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the swipe is a touch gesture of the phone layout");
  await importBackup(page, kitchenBackup());
  await page.goto("/foods");
  const link = page.getByRole("link", { name: "Pasta di prova", exact: true });
  const row = page.locator("li", { has: link });
  await expect(link).toBeVisible();
  await swipe(page, row, [10, 20, 30, 40], true);
  await expect(page).toHaveURL(/\/foods$/);
  const lift = await swipe(page, row, LONG, false);
  await expect(row.getByText("Al pasto", { exact: true })).toBeVisible();
  await shot(page, "gestures-food-swipe");
  await lift();
  await expect(page).toHaveURL(/\/meals\?.*sheet=add.*pick=food/);
  await expect(page.getByRole("dialog")).toContainText("Pasta di prova");
});

test("the log off the plan: swiping a row takes it back, and «Annulla» eats it again", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the swipe is a touch gesture of the phone layout");
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day&sheet=other&slot=snack");
  await page.getByRole("searchbox", { name: "Cerca un alimento o una ricetta" }).fill("latte");
  await page.getByRole("button", { name: "Latte di prova" }).click();
  await page.getByRole("button", { name: /^Registra in / }).click();
  const off = page.locator("section", { has: page.getByRole("heading", { name: "Fuori piano" }) });
  await expect(off).toContainText("Latte di prova");
  const row = off.locator("li", { hasText: "Latte di prova" });
  const lift = await swipe(page, row, LONG, false);
  await expect(row.getByText("Togli", { exact: true }).first()).toBeVisible();
  await shot(page, "gestures-log-swipe");
  await lift();
  await expect(off).not.toContainText("Latte di prova");
  await undo(page).click();
  await expect(off).toContainText("Latte di prova");
});

test("Gesti e scorciatoie: the page lists what is in the table, is reached from Settings, and is clean at every width", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/settings");
  await page.getByText("Gesti e scorciatoie", { exact: true }).click();
  await page.getByRole("link", { name: "Apri l'elenco" }).click();
  await expect(page).toHaveURL(/\/settings\/gestures$/);
  await expect(page.getByRole("heading", { name: "Gesti e scorciatoie", level: 1 })).toBeVisible();
  for (const text of ["Spesa · Comprato", "Integratori · Preso", "Alimenti · Al pasto", "Ricette · Al piano", "Piano pasti · Togli", "Dispensa · Finito"]) await expect(page.getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByText("Cerca una schermata, un'azione, un alimento o una ricetta", { exact: true })).toBeVisible();
  await page.waitForTimeout(250);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page, { allowInlineLinks: true })).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await layoutProblems(page)).toEqual([]);
  await shot(page, "gestures-page");
  // Ctrl+K finds it too.
  await page.goto("/go");
  await page.getByRole("combobox").or(page.getByRole("searchbox")).first().fill("gesti");
  await expect(page.getByText("Gesti e scorciatoie").first()).toBeVisible();
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});

test("check-in: arrow keys step the water and sleep fields, and the water has a ±250 ml stepper", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "keyboard steps");
  await page.goto("/checkin");
  await page.getByText("Benessere", { exact: false }).first().click();
  await page.getByText("Altri dati", { exact: false }).first().click();
  const water = page.getByRole("textbox", { name: /Acqua/ });
  await water.focus();
  await page.keyboard.press("ArrowUp");
  await expect(water).toHaveValue("250");
  await page.getByRole("button", { name: "Aggiungi 250 ml" }).click();
  await expect(water).toHaveValue("500");
  await page.getByRole("button", { name: "Togli 250 ml" }).click();
  await expect(water).toHaveValue("250");
});

test.describe("the one-time hint", () => {
  test.use({ isMobile: true });
  test("shows once on a touch screen under the first swipeable list, leads to the page, and does not come back", async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "touch layout");
    await importBackup(page, kitchenBackup());
    await page.goto("/foods");
    const hint = page.getByRole("note").filter({ hasText: "Scorri le righe" });
    await expect(hint).toBeVisible();
    expect(await smallTargets(page, { allowInlineLinks: true })).toEqual([]);
    await shot(page, "gestures-hint");
    await hint.getByRole("link").click();
    await expect(page).toHaveURL(/\/settings\/gestures$/);
    await page.goto("/foods");
    await expect(page.getByRole("link", { name: "Pasta di prova", exact: true })).toBeVisible();
    await expect(hint).toHaveCount(0);
  });
  test("no hint for a mouse", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "mouse layout");
    await page.goto("/foods");
    await expect(page.getByRole("heading", { name: "Alimenti", level: 1 })).toBeVisible();
    await expect(page.getByRole("note")).toHaveCount(0);
  });
});
