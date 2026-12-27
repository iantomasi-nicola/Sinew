import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { dayAt, kitchenBackup } from "./support/kitchen-backup";
import { weekdayIndex } from "./support/clock";
import { importBackup, noSidewaysScroll, shot, smallTargets, tallRowTitles, watchErrors } from "./support/page-checks";

/*
  The Meal Plan in a real browser, on the synthetic week of support/kitchen-backup.ts (day 0 is today). Worked out by hand:
    today  2 eggs of 60 g = 120 g -> 120 kcal, 6 P; pasta al sugo for 2 = the whole recipe (160 g + 200 g) = 360 g -> 360 kcal, 18 P
    today  total 480 kcal, 24 P. With the limits energy max 400 and protein min 30: 480 > 400 * 1.05 = 420 -> +80 kcal; 24 < 30 -> -6 g.
  Every food has 100 kcal, 5 P, 10 C, 3 F per 100 g, so 100 g added = 100 kcal.
*/

async function setLimits(page: import("@playwright/test").Page): Promise<void> {
  await page.goto("/meals?view=day&sheet=targets");
  await page.getByRole("region", { name: "Energia (kcal)" }).getByRole("textbox", { name: "Massimo" }).fill("400");
  await page.getByRole("region", { name: "Proteine (g)" }).getByRole("textbox", { name: "Minimo" }).fill("30");
  await page.getByRole("button", { name: "Salva i limiti" }).click();
  await expect(page.getByText("Limiti salvati.")).toBeVisible();
}

test("the day shows quantities, kcal and macros and the gap from the limits as numbers; it survives a reload and works offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await setLimits(page);

  // The gap from the limits is in the «Dettagli» mode of the day (the essentials show the goal bars).
  await page.goto("/meals?view=day&detail=1");
  await expect(page.getByRole("heading", { level: 1, name: "Piano pasti" })).toBeVisible();
  const lunch = page.locator("section", { has: page.getByRole("heading", { name: "Pranzo" }) });
  await expect(lunch).toContainText("Pasta al sugo di prova");
  await expect(lunch).toContainText("360 kcal");
  const gaps = page.getByRole("list", { name: "Scarto" });
  await expect(gaps).toContainText("+80 kcal");
  await expect(gaps).toContainText("sopra");
  await expect(gaps).toContainText("−6 g");
  await expect(gaps).toContainText("sotto");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  expect(await tallRowTitles(page)).toEqual([]);
  await shot(page, "mealplan-day");

  // Adding at dinner: search, one tap on the food, the quantity is already there (the last one planned), Add.
  await page.getByRole("link", { name: "Aggiungi alimento a Cena" }).click();
  await page.getByRole("searchbox", { name: "Cerca un alimento o una ricetta" }).fill("latte");
  await page.getByRole("button", { name: "Latte di prova" }).click();
  await shot(page, "mealplan-add");
  await page.getByRole("button", { name: "Aggiungi a Cena" }).click();
  const dinner = page.locator("section", { has: page.getByRole("heading", { name: "Cena" }) });
  await expect(dinner).toContainText("Latte di prova");
  // The milk was planned at 250 ml before, so 250 ml is suggested (not 100). 480 + 250 = 730 kcal now: over by 330.
  await expect(dinner).toContainText("250 ml");
  await expect(gaps).toContainText("+330 kcal");

  // Undo, then it is gone; reload keeps the state; redo brings it back.
  await page.getByRole("button", { name: /^Annulla: aggiungi Latte di prova/ }).first().click();
  await expect(dinner).not.toContainText("Latte di prova");
  await expect(gaps).toContainText("+80 kcal");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Pranzo" })).toBeVisible();
  await expect(gaps).toContainText("+80 kcal");

  // Offline: the screen opens from the installed app and a change is saved on the device.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/meals?view=day");
  await page.getByRole("button", { name: "Segna mangiato" }).first().click();
  await expect(page.getByRole("button", { name: "Mangiato", exact: true })).toBeVisible();
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByRole("button", { name: "Mangiato", exact: true })).toBeVisible();

  expect(errors.filter((e) => !e.includes("net::ERR_INTERNET_DISCONNECTED") && !e.includes("Failed to load resource"))).toEqual([]);
});

test("the week has seven days, each with its numbers; a day is copied, moved and swapped with undo, and a reload keeps it", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await setLimits(page);

  await page.goto("/meals?view=week");
  await expect(page.getByRole("article")).toHaveCount(7);
  const today = page.locator("article[data-today]");
  await expect(today).toContainText("480");
  await expect(today).toContainText("+80 kcal");
  await expect(today).toContainText("−6 g");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "mealplan-week");

  // Copy today onto another day of the week with the day sheet (no dragging).
  await today.getByRole("link", { name: /Copia, sposta, scambia/ }).click();
  // The strip shows the week; today is marked «qui» and cannot be chosen, any other day can.
  // A day of this week with no meals in the fixture (which fills today and the two days after it): yesterday, or on a Monday Thursday.
  await page.getByRole("radiogroup", { name: "Verso quale giorno?" }).locator(`input[type="radio"][value="${dayAt(weekdayIndex() === 0 ? 3 : -1)}"]`).check();
  await shot(page, "mealplan-day-sheet");
  await page.getByRole("button", { name: /^Copia su / }).click();
  await expect(page.getByText(/^Copiato: /)).toBeVisible();
  // The copy has the same 480 kcal and the same gaps.
  await expect(page.getByText("+80 kcal")).toHaveCount(2);

  // Undo and redo, again and again.
  for (let round = 0; round < 2; round += 1) {
    await page.getByRole("button", { name: /^Annulla: copia/ }).click();
    await expect(page.getByText("+80 kcal")).toHaveCount(1);
    await page.getByRole("button", { name: /^Ripeti: copia/ }).click();
    await expect(page.getByText("+80 kcal")).toHaveCount(2);
  }
  await page.reload();
  await expect(page.getByText("+80 kcal")).toHaveCount(2);

  // Swap two meals of the same day (breakfast and lunch of today), then the whole day with another.
  await today.getByRole("link", { name: /Copia, sposta, scambia/ }).click();
  await page.getByRole("radio", { name: "Scambia pasti" }).check();
  await page.getByRole("radiogroup", { name: "Questo pasto" }).getByRole("radio", { name: "Colazione" }).check();
  await page.getByRole("radiogroup", { name: "Con quale pasto?" }).getByRole("radio", { name: "Pranzo" }).check();
  await shot(page, "mealplan-swap-meals");
  await page.getByRole("button", { name: "Scambia i pasti" }).click();
  await expect(page.getByText("Scambiati: Colazione ↔ Pranzo.")).toBeVisible();
  await expect(today.locator("section", { has: page.getByRole("heading", { name: "Colazione" }) })).toContainText("Pasta al sugo di prova");
  await page.getByRole("button", { name: /^Annulla: scambia Colazione/ }).first().click();
  await expect(today.locator("section", { has: page.getByRole("heading", { name: "Colazione" }) })).toContainText("Uova di prova");

  // One meal of today with one meal of another day (lunch of today with the snack of a neighbouring day): any label on either side.
  await today.getByRole("link", { name: /Copia, sposta, scambia/ }).click();
  await page.getByRole("radio", { name: "Scambia pasti" }).check();
  await page.getByRole("radiogroup", { name: "Questo pasto" }).getByRole("radio", { name: "Pranzo" }).check();
  // Any other day of the week: the strip lists today too (a meal can be swapped within the day), so the radio of today is left out.
  const todayLabel = (await today.getAttribute("aria-label"))!;
  await page.getByRole("radiogroup", { name: "Con quale giorno?" }).locator(`input:not([aria-label="${todayLabel}"])`).first().check();
  await page.getByRole("radiogroup", { name: "Con quale pasto?" }).getByRole("radio", { name: "Spuntino" }).check();
  await page.getByRole("button", { name: "Scambia i pasti" }).click();
  await expect(page.getByText(/^Scambiati: Pranzo .* ↔ Spuntino /)).toBeVisible();
  await expect(today.locator("section", { has: page.getByRole("heading", { name: "Pranzo" }) })).not.toContainText("Pasta al sugo di prova");
  await page.getByRole("button", { name: /^Annulla: scambia Pranzo/ }).first().click();
  await expect(today.locator("section", { has: page.getByRole("heading", { name: "Pranzo" }) })).toContainText("Pasta al sugo di prova");

  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});

test("a day dragged onto another moves its meals, and Undo takes them back", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "dragging is a desktop interaction; phone and tablet use the day sheet");
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=week");
  const today = page.locator("article[data-today]");
  await expect(today).toContainText("480");
  // The neighbouring row (above, or below on a Monday): both rows are on screen, so the page does not have to scroll.
  const above = await today.locator("xpath=preceding-sibling::article").count();
  const target = above > 0 ? today.locator("xpath=preceding-sibling::article[1]") : today.locator("xpath=following-sibling::article[1]");
  const from = (await today.locator("header").boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 40, { steps: 5 });
  await page.mouse.move(to.x + 60, to.y + 20, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByText(/^Spostato: /)).toBeVisible();
  await expect(today).not.toContainText("480");
  await page.getByRole("button", { name: /^Annulla: sposta/ }).first().click();
  await expect(today).toContainText("480");
});

test("an empty day of the week is one thin row, and the add and day actions are quiet links that keyboard and touch can reach", async ({ page }, info) => {
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=week");
  const empty = page.locator("article[data-empty]").first();
  const filled = page.locator("article[data-today]");
  await expect(empty).toBeVisible();
  const emptyBox = (await empty.boundingBox())!;
  const filledBox = (await filled.boundingBox())!;
  // Desktop: about one touch target tall; smaller screens stack the four meals under the day but stay well under a filled day.
  if (info.project.name === "desktop") expect(emptyBox.height).toBeLessThan(80);
  expect(emptyBox.height).toBeLessThan(filledBox.height);

  // The day menu is always reachable by keyboard: focusing it shows it, and it is a real link to the day sheet.
  const menu = empty.getByRole("link", { name: /Copia, sposta, scambia/ });
  await menu.focus();
  await expect(menu).toBeFocused();
  await expect(menu).toHaveCSS("opacity", "1");
  const box = (await menu.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(43.5);
  expect(box.height).toBeGreaterThanOrEqual(43.5);
  await expect(empty.getByRole("link", { name: /Aggiungi a Colazione/ })).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await smallTargets(page)).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);
});

test("the bottom bar of the phone never covers the end of the plan, in the day and in the week", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the bottom bar exists only on the phone");
  await importBackup(page, kitchenBackup());
  for (const view of ["day", "week"]) {
    await page.goto(`/meals?view=${view}`);
    await expect(page.getByRole("heading", { name: "Piano pasti" })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const navTop = (await page.getByRole("navigation", { name: "Navigazione principale" }).boundingBox())!.y;
    // The last thing on the page ends above the bar once the page is scrolled to the end.
    const bottom = await page.evaluate(() => {
      const last = Array.from(document.querySelectorAll("main *")).filter((el) => el.getBoundingClientRect().height > 0).at(-1)!;
      return last.getBoundingClientRect().bottom;
    });
    expect(bottom, `the end of the ${view} view is under the bar`).toBeLessThanOrEqual(navTop);
  }
});

test("one meal is copied and pasted from its named menu, the day and the meals show their cost, and the numbers stay once", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=week");
  const today = page.locator("article[data-today]");
  await expect(today).toContainText("480");
  // Eggs 0,60 + the recipe 1,13 = 1,73 EUR, all with a recorded price.
  await expect(today).toContainText(/Costo\s*1,73\s€/);
  await expect(today.locator("section", { has: page.getByRole("heading", { name: "Pranzo" }) })).toContainText("1,13");

  // One named «⋯» per meal (the same menu as the day view), not a row of glyphs: copy in one meal's menu, paste in another's.
  await today.getByRole("link", { name: /^Altre azioni: Colazione/ }).click();
  const menu = page.getByRole("dialog");
  await expect(menu.getByRole("button", { name: /^Incolla in: Colazione/ })).toBeDisabled();
  await menu.getByRole("button", { name: /^Copia: Colazione/ }).click();
  await today.getByRole("link", { name: /^Altre azioni: Cena/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Incolla in: Cena/ }).click();
  await expect(page.getByText(/^Incollato in /)).toBeVisible();
  const dinner = today.locator("section", { has: page.getByRole("heading", { name: "Cena" }) });
  await expect(dinner).toContainText("Uova di prova");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "mealplan-week-clip");
  await page.getByRole("button", { name: /^Annulla: incolla in/ }).first().click();
  await expect(dinner).not.toContainText("Uova di prova");
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});

test("the library beside the week: a recipe dragged onto a meal brings its ingredients, and the + of a row does it without dragging", async ({ page }, info) => {
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=week&library=1");
  const library = page.getByRole("complementary", { name: "Libreria" });
  await expect(library).toBeVisible();
  const today = page.locator("article[data-today]");
  await shot(page, "mealplan-library");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  if (info.project.name === "desktop") {
    const dinner = today.locator("section", { has: page.getByRole("heading", { name: "Cena" }) });
    await library.getByText("Pasta al sugo di prova").dragTo(dinner);
    await expect(page.getByText("Aggiunto: Pasta al sugo di prova.")).toBeVisible();
    // One serving of a 2-serving recipe (160 g pasta + 200 g sauce): 80 g and 100 g, as separate entries.
    await expect(dinner).toContainText("Pasta di prova");
    await expect(dinner).toContainText("80 g");
    await expect(dinner).toContainText("Sugo di prova");
    await page.getByRole("button", { name: /^Annulla: aggiungi Pasta al sugo/ }).first().click();
    await expect(dinner).not.toContainText("80 g");
  }

  // Without dragging: the «+» opens the add sheet with the food chosen, and a half pack is one tap.
  await library.getByRole("link", { name: "Aggiungi Latte di prova" }).click();
  await page.getByRole("button", { name: "½ confezione" }).click();
  await expect(page.getByRole("button", { name: "½ confezione" })).toHaveAttribute("aria-pressed", "true");
  await shot(page, "mealplan-add-pack");
  await page.getByRole("button", { name: /^Aggiungi a / }).click();
  await expect(page.getByText("Aggiunto: Latte di prova.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("complementary", { name: "Libreria" })).toBeVisible();
});

test("an entry is locked from its sheet, and «fill the gaps» says honestly when there is no habit to read", async ({ page }) => {
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day");
  await page.getByRole("link", { name: /^Uova di prova/ }).click();
  await page.getByText("Altre azioni", { exact: true }).click();
  await page.getByRole("switch", { name: "Bloccata" }).click();
  await expect(page.getByText("Bloccata: Uova di prova.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Togli dal piano" })).toBeDisabled();
  expect(await axeViolations(page)).toEqual([]);

  await page.goto("/meals?view=week&sheet=fill");
  await expect(page.getByRole("heading", { name: "Riempi i buchi" })).toBeVisible();
  await expect(page.getByText(/Non ho ancora pasti registrati/)).toBeVisible();
  await shot(page, "mealplan-fill");
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
});

test("every sheet of the plan is a real window: named, with one filled button, no sideways scroll, no accessibility violation, targets of 44 px", async ({ page }) => {
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=week");
  await expect(page.locator("article[data-today]")).toBeVisible();
  const sheets: readonly (readonly [string, string, RegExp])[] = [
    ["add", "/meals?view=day&sheet=add&slot=dinner", /^Aggiungi a Cena$/],
    ["day", "/meals?view=day&sheet=day", /^Applica$/],
    ["other", "/meals?view=day&sheet=other", /^Registra in /],
    ["fill", "/meals?view=week&sheet=fill", /^Aggiungi \d+$/],
    ["targets", "/meals?view=day&sheet=targets", /^Salva i limiti$/],
  ];
  for (const [name, path, primary] of sheets) {
    await page.goto(path);
    const dialog = page.getByRole("dialog");
    await expect(dialog, name).toBeVisible();
    await expect(dialog.getByRole("button", { name: primary }), name).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Chiudi" }), name).toBeVisible();
    expect(await noSidewaysScroll(page), name).toBe(true);
    expect(await axeViolations(page), name).toEqual([]);
    expect((await smallTargets(page)).filter((m) => !m.startsWith("a «")), name).toEqual([]);
    await shot(page, `mealplan-sheet-${name}`);
    // The sheet is a place, not a state: closing it with the X goes back to the plan.
    await dialog.getByRole("button", { name: "Chiudi" }).click();
    await expect(dialog, name).toBeHidden();
  }
});
