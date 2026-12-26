import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { dayAt } from "./support/clock";
import { ids as foodIds, kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";
import { uuid } from "./support/fill-limits-data";

/*
  The week view of the Meal Plan: recurring meals proposed for the whole week (SNW-4205). The rule repeats every day, so the specs
  do not depend on the weekday they run on; only the days from today on get a proposal.
*/
const DAILY = record("recurring_meals", uuid(700), { id: uuid(700), name: "Cena fissa", slot: "dinner", weekdays: [0, 1, 2, 3, 4, 5, 6], refs: [{ kind: "food", foodId: foodIds.pasta, quantity: { amount: 80, unit: "g" } }], paused: false, skipped: [] });

test("the recurring meals are proposed for the days of the week, all added in one tap and undone in one tap", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup({ extra: [DAILY] }));
  await page.goto("/meals?view=week");
  const list = page.getByRole("list", { name: "Ricorrenti della settimana" });
  const rows = list.getByRole("listitem");
  await expect(rows.first()).toBeVisible();
  const n = await rows.count();
  expect(n).toBeGreaterThan(0);
  await expect(rows.first()).toContainText("Cena fissa");
  await expect(rows.first()).toContainText("Cena");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "week-recurring");

  await page.getByRole("button", { name: /^Aggiungi (tutti \(\d+\)|al piano: Cena fissa)/ }).first().click();
  await expect(page.getByRole("list", { name: "Ricorrenti della settimana" })).toHaveCount(0);
  await page.getByRole("button", { name: "Annulla", exact: true }).first().click();
  await expect(page.getByRole("list", { name: "Ricorrenti della settimana" }).getByRole("listitem")).toHaveCount(n);
  expect(errors.filter((e) => e.includes("pageerror"))).toEqual([]);
});

const TEMPLATE = record("week_templates", uuid(701), {
  id: uuid(701),
  name: "Settimana tipo",
  entries: [
    { offset: 0, slot: "lunch", ref: { kind: "food", foodId: foodIds.pasta, quantity: { amount: 90, unit: "g" } } },
    { offset: 2, slot: "dinner", ref: { kind: "food", foodId: foodIds.eggs, quantity: { amount: 2, unit: "piece" } } },
  ],
});

test("a template is applied to the next four weeks in one go, with the preview by week and a single undo (SNW-821)", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup({ extra: [TEMPLATE] }));
  // Two weeks on is empty whatever today is (the synthetic plan reaches two days ahead).
  await page.goto(`/meals?view=week&date=${dayAt(14)}&sheet=template&template=${uuid(701)}`);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radiogroup", { name: "Settimane" }).getByRole("radio", { name: "4", exact: true }).check({ force: true });
  const preview = dialog.getByRole("list", { name: "Cosa cambia" });
  await expect(preview.getByRole("listitem")).toHaveCount(4);
  await expect(preview.getByRole("listitem").first()).toContainText("aggiunge 2");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "template-weeks");
  await dialog.getByRole("button", { name: /^Sostituisci 4 settimane da / }).click();
  await expect(page.getByText(/applicato a 4 settimane/)).toBeVisible();

  // The fourth week holds its meals too (moved with the arrows of the screen, so the history of the plan is kept).
  const next = page.getByRole("button", { name: "Successivo" });
  for (let i = 0; i < 3; i += 1) await next.click();
  await expect(page.getByRole("link", { name: "Pasta di prova" }).first()).toBeVisible();
  // One undo takes all four weeks back.
  await page.getByRole("button", { name: /^Annulla: / }).click();
  await expect(page.getByRole("link", { name: "Pasta di prova" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("link", { name: "Pasta di prova" })).toHaveCount(0);
  expect(errors.filter((e) => e.includes("pageerror"))).toEqual([]);
});

test("a meal of the week has the same «more actions» menu as in the day view, with the names of the actions, and an empty day's links fit at 390 (SNW-1080)", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=week");
  // Today's lunch is filled in the synthetic week: hover its cell (the glyph shows with a pointer that hovers) and open the menu.
  const cell = page.getByRole("region", { name: /Pranzo$/ }).filter({ hasText: "Pasta al sugo di prova" }).first();
  await cell.hover();
  await cell.getByRole("link", { name: /^Altre azioni: Pranzo/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: /^Copia: / })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Incolla in: / })).toBeDisabled();
  await expect(dialog.getByRole("link", { name: "Scambia con un altro pasto" })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  await page.getByRole("button", { name: "Chiudi" }).click();

  // The empty days show their four «+ meal» links whole: no word is broken in two.
  const broken = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>("a[class*='quickLink'] span")).filter((el) => el.getClientRects().length > 1 || el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent));
  expect(broken).toEqual([]);
  await shot(page, "week-empty-days");
  expect(errors.filter((e) => e.includes("pageerror"))).toEqual([]);
});

test("a planned treat is declared on its day of the week and is edited in full: label, source, macros; eaten with other kcal (SNW-952, SNW-953)", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day&sheet=add&slot=dinner");
  await page.getByRole("radio", { name: "Sgarro a kcal" }).check();
  await page.getByRole("button", { name: "800", exact: true }).click();
  await page.getByRole("textbox", { name: "Che cos'era (facoltativo)" }).fill("pizza");
  await page.getByRole("button", { name: /^Aggiungi a / }).click();
  await expect(page.getByTestId("treat-declared")).toBeVisible();

  await page.goto("/meals?view=week");
  await expect(page.getByTestId("week-treat")).toHaveText("Sgarro 800 kcal");
  expect(await noSidewaysScroll(page)).toBe(true);
  await shot(page, "week-treat");

  await page.goto("/meals?view=day");
  await page.getByRole("link", { name: "pizza", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Che cos'era (facoltativo)" }).fill("pizza margherita");
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "treat-edit");
  await dialog.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("link", { name: "pizza margherita", exact: true })).toBeVisible();

  await page.getByRole("link", { name: /^Segna mangiato con un'altra dose: pizza margherita/ }).click();
  const eat = page.getByRole("dialog");
  await eat.getByRole("textbox", { name: "Kcal" }).fill("600");
  await shot(page, "treat-eat");
  await eat.getByRole("button", { name: "Segna mangiato" }).click();
  await expect(page.getByText("mangiato 600 kcal invece di 800 kcal")).toBeVisible();
  expect(errors.filter((e) => e.includes("pageerror"))).toEqual([]);
});

test("the week as a whole is compared with seven times the limits, with the sign, the word and the number (SNW-824)", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day&sheet=targets");
  await page.getByRole("region", { name: "Energia (kcal)" }).getByRole("textbox", { name: "Minimo" }).fill("1000");
  await page.getByRole("button", { name: "Salva i limiti" }).click();
  await expect(page.getByText("Limiti salvati.")).toBeVisible();
  await page.goto("/meals?view=week");
  const gap = page.getByRole("list", { name: "Scarto della settimana intera dai limiti (sette giorni)" });
  await expect(gap).toBeVisible();
  // 7 * 1000 = 7000 kcal at least; the synthetic week plans far less, whatever day it is run, and the week is not over (the planned days are ahead): «Settimana in corso» with a negative number.
  await expect(gap).toContainText(/−\d/);
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "week-gap");
  expect(errors.filter((e) => e.includes("pageerror"))).toEqual([]);
});

test("the E key on an entry with the focus marks it eaten, and again takes it back (SNW-1457 alternative)", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day");
  const entry = page.getByRole("link", { name: "Uova di prova", exact: true });
  await entry.focus();
  await page.keyboard.press("e");
  await expect(page.getByRole("button", { name: "Mangiato" }).first()).toBeVisible();
  await entry.focus();
  await page.keyboard.press("e");
  await expect(page.getByRole("button", { name: "Segna mangiato" }).first()).toBeVisible();
  expect(errors.filter((e) => e.includes("pageerror"))).toEqual([]);
});

test("the library beside the week is narrowed to the favourites and to the pantry (SNW-602)", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=week");
  await page.getByRole("button", { name: "Libreria" }).click();
  const library = page.getByRole("complementary", { name: /Libreria/ });
  await expect(library.getByRole("listitem").first()).toBeVisible();
  const all = await library.getByRole("listitem").count();
  expect(all).toBeGreaterThan(0);
  await library.getByRole("button", { name: "Solo preferiti" }).click();
  await expect(library.getByRole("listitem")).toHaveCount(0);
  await library.getByRole("button", { name: "Solo preferiti" }).click();
  await library.getByRole("button", { name: "In dispensa" }).click();
  await expect(library.getByRole("button", { name: "In dispensa" })).toHaveAttribute("aria-pressed", "true");
  expect(await library.getByRole("listitem").count()).toBeLessThanOrEqual(all);
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "week-library-filters");
  expect(errors.filter((e) => e.includes("pageerror"))).toEqual([]);
});
