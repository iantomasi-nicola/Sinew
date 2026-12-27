import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { dayAt, kitchenBackup } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Week templates, the evident gap from the limits and the keyboard shortcuts, in a real browser, on the synthetic week of
  support/kitchen-backup.ts (day 0 is today). Worked out by hand, every food 100 kcal / 5 P per 100 g:
    today  2 eggs of 60 g (120 kcal, 6 P) + pasta al sugo for 2 (360 kcal, 18 P) = 480 kcal, 24 P
    limits energy max 400, protein min 30: 480 > 400 * 1.05 -> +80 kcal over; 24 < 30 -> -6 g under
    eating both today: 480 kcal eaten -> +80 kcal over (the plan and the log agree here)
*/

async function setLimits(page: Page): Promise<void> {
  await page.goto("/meals?view=day&sheet=targets");
  await page.getByRole("region", { name: "Energia (kcal)" }).getByRole("textbox", { name: "Massimo" }).fill("400");
  await page.getByRole("region", { name: "Proteine (g)" }).getByRole("textbox", { name: "Minimo" }).fill("30");
  await page.getByRole("button", { name: "Salva i limiti" }).click();
  await expect(page.getByText("Limiti salvati.")).toBeVisible();
}

async function saveTemplate(page: Page, name: string): Promise<void> {
  await page.goto("/meals?view=week&sheet=templates");
  await page.getByRole("textbox", { name: "Nome del modello" }).fill(name);
  await page.getByRole("button", { name: `Salva come «${name}»` }).click();
  await expect(page.getByText(`Modello «${name}» salvato.`)).toBeVisible();
}

test("a week is saved as a template, applied to another week with a preview, taken back with one undo, renamed and deleted with an undo; it survives a reload", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await saveTemplate(page, "Settimana tipo");

  await page.reload();
  await expect(page.getByRole("link", { name: "Settimana tipo" })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
  expect((await smallTargets(page)).filter((m) => !m.startsWith("a «"))).toEqual([]);
  await shot(page, "templates-list");

  // A week two weeks on is empty whatever today is (the synthetic plan reaches 2 days ahead, which on a Sunday is already «next week»): the template opens there, with «Sostituisci» chosen and the days that change listed.
  await page.goto(`/meals?view=week&date=${dayAt(14)}&sheet=templates`);
  await page.getByRole("link", { name: "Settimana tipo" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("list", { name: "Cosa cambia" })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
  expect((await smallTargets(page)).filter((m) => !m.startsWith("a «"))).toEqual([]);
  await shot(page, "template-apply");
  await dialog.getByRole("button", { name: /^Sostituisci la settimana del / }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/^Applicato «Settimana tipo» alla settimana del /)).toBeVisible();
  // The week that was filled shows meals now: its days are no longer the thin empty rows.
  await expect(page.locator("article[data-empty]")).not.toHaveCount(7);

  // One undo takes the whole template back.
  await page.getByRole("button", { name: /^Annulla: applica «Settimana tipo»/ }).click();
  await expect(page.locator("article[data-empty]")).toHaveCount(7);

  // Applied again, it is written for good: it is still there after a reload.
  await page.getByRole("button", { name: /^Ripeti: applica «Settimana tipo»/ }).click();
  await expect(page.locator("article[data-empty]")).not.toHaveCount(7);
  await page.reload();
  await expect(page.locator("article[data-empty]")).not.toHaveCount(7);

  // Rename, then delete in two steps; the undo of the snackbar puts it back.
  await page.goto("/meals?view=week&sheet=templates");
  await page.getByRole("link", { name: "Settimana tipo" }).click();
  await page.getByRole("textbox", { name: "Nome", exact: true }).fill("Carico");
  await page.getByRole("button", { name: "Rinomina" }).click();
  await expect(page.getByText("Rinominato in «Carico».")).toBeVisible();
  await page.getByRole("button", { name: "Elimina il modello" }).click();
  await page.getByRole("group", { name: "Eliminare «Carico»?" }).getByRole("button", { name: "Elimina" }).click();
  // The sheet leaves with the template, so the snackbar and its undo are within reach.
  await expect(page.getByText("Eliminato «Carico».")).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("button", { name: "Annulla", exact: true, disabled: false }).click();
  await page.getByRole("link", { name: "Modelli", exact: true }).click();
  await expect(page.getByRole("link", { name: "Carico" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a template is updated with the week on screen (with an undo) and duplicated under a new name", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await saveTemplate(page, "Settimana tipo");
  await page.goto("/meals?view=week&sheet=templates");
  await page.getByRole("link", { name: "Settimana tipo" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Aggiorna con la settimana corrente" })).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect((await smallTargets(page)).filter((m) => !m.startsWith("a «"))).toEqual([]);
  await shot(page, "template-keep");
  await dialog.getByRole("button", { name: "Aggiorna con la settimana corrente" }).click();
  // The sheet leaves with the write, so the snackbar and its «Annulla» are within reach.
  await expect(page.getByText("Modello «Settimana tipo» aggiornato con la settimana corrente.")).toBeVisible();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Annulla", exact: true, disabled: false }).click();
  await expect(page.getByText("Ripristinato «Settimana tipo».")).toBeVisible();
  await page.goto("/meals?view=week&sheet=templates");
  await page.getByRole("link", { name: "Settimana tipo" }).click();
  await dialog.getByRole("button", { name: "Duplica" }).click();
  await expect(page.getByText("Creato «Settimana tipo (copia)».")).toBeVisible();
  await page.goto("/meals?view=week&sheet=templates");
  await expect(page.getByRole("link", { name: "Settimana tipo (copia)" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the gap from the limits is evident in the week and in the day: a verdict in words, signed numbers, and what was eaten apart from the plan", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await setLimits(page);

  await page.goto("/meals?view=week");
  const today = page.locator("article[data-today]");
  await expect(today.getByText("Sopra i limiti")).toBeVisible();
  await expect(today.getByText("+80 kcal")).toBeVisible();
  await expect(today.getByText("−6 g")).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
  await shot(page, "week-gap");

  await page.goto("/meals?view=day&detail=1");
  const eat = page.getByRole("button", { name: "Segna mangiato", exact: true });
  await eat.first().click();
  await expect(eat).toHaveCount(1);
  await eat.first().click();
  await expect(eat).toHaveCount(0);
  // Eaten as planned: the gap is said once (the plan's), with one verdict; no second block repeats it for what was eaten.
  const gap = page.getByRole("list", { name: "Scarto del mangiato e del previsto" });
  await expect(gap).toContainText("+80 kcal");
  await expect(gap).toContainText("sopra");
  await expect(page.getByText("Sopra i limiti")).toHaveCount(1);
  await expect(page.getByRole("list", { name: /^Scarto/ })).toHaveCount(1);
  expect(await axeViolations(page)).toEqual([]);
  await shot(page, "day-gap");

  // Today shows the same eaten gap, once, as the energy bar of the day (the diary bars replaced the gap list there).
  await page.goto("/");
  await expect(page.getByRole("meter", { name: /^Energia: Oltre l'obiettivo di 80 kcal/ })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("the Shortcuts sheet is a route with every key, and on a computer Alt+Shift keys open the planner's places", async ({ page }, info) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day&sheet=keys");
  const dialog = page.getByRole("dialog", { name: "Scorciatoie da tastiera" });
  await expect(dialog.getByRole("list", { name: "Scorciatoie da tastiera" })).toBeVisible();
  await expect(dialog.locator("kbd").first()).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
  expect((await smallTargets(page)).filter((m) => !m.startsWith("a «"))).toEqual([]);
  await shot(page, "keys-sheet");
  await dialog.getByRole("button", { name: "Chiudi" }).click();
  await expect(dialog).toBeHidden();

  test.skip(info.project.name !== "desktop", "keys are for a computer");
  await expect(page.getByRole("link", { name: "Scorciatoie" })).toBeVisible();
  await page.keyboard.press("Alt+Shift+D");
  await expect(page.getByRole("dialog", { name: "Modelli di settimana" })).toBeVisible();
  // With a sheet open the keys leave the page alone; Escape closes it, and then they work again.
  await page.keyboard.press("Alt+Shift+K");
  await expect(page.getByRole("dialog", { name: "Modelli di settimana" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.keyboard.press("Alt+Shift+K");
  await expect(page.getByRole("dialog", { name: "Scorciatoie da tastiera" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.keyboard.press("Alt+Shift+ArrowRight");
  await expect(page).toHaveURL(/date=/);
  await page.keyboard.press("Alt+Shift+O");
  await expect(page).not.toHaveURL(/date=/);
  // Typing in a field never triggers a key.
  await page.goto("/meals?view=week&sheet=templates");
  await page.getByRole("textbox", { name: "Nome del modello" }).press("Alt+Shift+K");
  await expect(page.getByRole("dialog", { name: "Modelli di settimana" })).toBeVisible();
  expect(errors).toEqual([]);
});
