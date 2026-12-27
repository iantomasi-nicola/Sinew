import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { backupWith } from "./support/backup-file";
import { dayAt, record } from "./support/kitchen-backup";
import { layoutProblems, quietGesture } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, smallTargets, watchErrors } from "./support/page-checks";
import { pickDay } from "./support/pick-day";

/*
  Supplements in a real browser, on synthetic data. Times are written as clock times at the two ends of the day so the test does not depend
  on the hour it runs at: 00:00 has always come, 23:59 almost never has (a dose at 23:59 is «due» only in that minute).

    Creatine      00:00 and 23:59, 40 doses       (2 a day: 20 days of stock)
    Vitamin D     00:00, 3 doses, with food       (1 a day: 3 days, so «low stock»)
    Omega 3       paused                          (never listed as a dose)
    doses of today: 3 (Creatine twice, Vitamin D once)   -> «3 to take»
    adherence on this data: nothing before today and no start day, so every past day is a miss; the figure is not asserted, only that it shows.

    E2E_SHOTS=/path/to/folder E2E_PORT=5540 pnpm --filter @sinew/e2e test supplements --trace off
*/

const uuid = (n: number): string => `00000000-0000-4000-8000-${(0xe500 + n).toString(16).padStart(12, "0")}`;
const ID = { creatine: uuid(1), vitd: uuid(2), omega: uuid(3) } as const;

function backup(): Buffer {
  return backupWith([], [
    record("supplements", ID.creatine, { id: ID.creatine, name: "Creatina", dose: "5 g", times: ["00:00", "23:59"], days: [], stock: 40, withFood: false, active: true, since: dayAt(-30) }),
    record("supplements", ID.vitd, { id: ID.vitd, name: "Vitamina D", dose: "2000 UI", times: ["00:00"], days: [], stock: 3, withFood: true, active: true, since: dayAt(-30) }),
    record("supplements", ID.omega, { id: ID.omega, name: "Omega 3", times: ["~d"], days: [], withFood: true, active: false }),
  ]);
}

/** The picture of what is on screen now (the viewport, not the whole page: what a person sees), when E2E_SHOTS names a folder. */
async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env["E2E_SHOTS"];
  if (dir === undefined) return;
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${dir}/${test.info().project.name}-${name}.png` });
}

async function measure(page: Page, label: string): Promise<void> {
  await page.waitForTimeout(250);
  expect(await axeViolations(page), `${label}: axe`).toEqual([]);
  expect(await smallTargets(page, { allowInlineLinks: true }), `${label}: targets under 44 px`).toEqual([]);
  expect(await noSidewaysScroll(page), `${label}: sideways scroll`).toBe(true);
  expect(await layoutProblems(page), `${label}: layout`).toEqual([]);
}

test("supplements: today's doses by time, one tap, take-all, undo, reload and offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  await importBackup(page, backup());

  // Today lists the doses by time in its reminders, with one tap per time and what was not taken yesterday in one quiet line; the Check-in says the count once.
  await page.goto("/");
  const card = page.getByRole("region", { name: "Promemoria" });
  await expect(card).toBeVisible();
  await expect(card.getByRole("button", { name: "Segna preso: Creatina, Vitamina D, 00:00" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Segna preso: Creatina, 23:59" })).toBeVisible();
  const row = card.getByRole("link", { name: /^Ieri non presi: / });
  await expect(row).toBeVisible();
  const gesture = await quietGesture(page, (await row.textContent()) ?? "");
  expect(gesture.weight).toBeLessThan(600);
  expect(gesture.height).toBeGreaterThanOrEqual(44);
  await measure(page, "today");
  await card.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await shot(page, "supplements-today");
  await page.goto("/checkin");
  await expect(page.getByRole("link", { name: "Integratori: 3 da prendere" })).toBeVisible();
  await measure(page, "checkin");
  await page.getByRole("link", { name: "Integratori: 3 da prendere" }).evaluate((el) => el.scrollIntoView({ block: "center" }));
  await shot(page, "supplements-checkin");
  await page.getByRole("link", { name: "Integratori: 3 da prendere" }).click();

  // The screen: groups by time, the paused one is not a dose, Vitamin D is low on stock.
  await expect(page).toHaveURL(/\/checkin\/supplements$/);
  await expect(page.getByRole("heading", { level: 1, name: "Integratori" })).toBeVisible();
  const midnight = page.getByRole("region", { name: /^00:00/ });
  await expect(midnight.getByText("Creatina")).toBeVisible();
  await expect(midnight.getByText("Vitamina D")).toBeVisible();
  await expect(midnight.getByText("2000 UI · Con cibo")).toBeVisible();
  await expect(midnight.getByText("Scorta bassa: circa 3 giorni")).toBeVisible();
  await expect(page.getByRole("region", { name: /^23:59/ }).getByText("Creatina")).toBeVisible();
  await expect(page.getByText("Omega 3", { exact: true }).first()).toBeVisible(); // in «I tuoi integratori», paused
  await expect(page.getByRole("list").getByText("In pausa")).toBeVisible();
  await measure(page, "screen");
  await shot(page, "supplements");

  // One tap on one dose, then take it back.
  await page.getByRole("button", { name: /^Segna preso: Vitamina D, 00:00$/ }).click();
  await expect(midnight.getByText(/^Preso alle \d\d:\d\d$/)).toBeVisible();
  await page.getByRole("button", { name: "Annulla preso: Vitamina D, 00:00" }).click();
  await expect(midnight.getByText(/^Preso alle/)).toHaveCount(0);

  // Everything due at the same time with one tap; the snackbar offers the undo.
  await page.getByRole("button", { name: "Prendi tutti: integratori delle 00:00" }).click();
  await expect(midnight.getByText(/^Preso alle \d\d:\d\d$/)).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Prendi tutti: integratori delle 00:00" })).toHaveCount(0);
  await shot(page, "supplements-taken");

  // It survives a reload and works offline.
  await page.reload();
  await expect(midnight.getByText(/^Preso alle \d\d:\d\d$/)).toHaveCount(2);
  // The service worker registers once the first screen is shown: wait until it controls the page before going offline.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await expect(midnight.getByText(/^Preso alle \d\d:\d\d$/)).toHaveCount(2);
  await page.getByRole("button", { name: /^Segna preso: Creatina, 23:59$/ }).click();
  await expect(page.getByRole("region", { name: /^23:59/ }).getByText(/^Preso alle/)).toBeVisible();
  await context.setOffline(false);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Integratori: tutti presi oggi" })).toBeVisible();

  expect(errors).toEqual([]);
});

test("supplements: a day that is over is ticked as «late»; the stock counts down with each tick", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, backup());
  await page.goto("/checkin/supplements");
  await expect(page.getByRole("region", { name: /^00:00/ })).toBeVisible();
  const yesterday = dayAt(-1);
  await pickDay(page.locator("main"), yesterday);
  await expect(page.getByRole("region", { name: /^00:00/ }).getByText("Non preso")).toHaveCount(2);
  await page.getByRole("button", { name: /^Segna preso: Vitamina D, 00:00$/ }).click();
  await expect(page.getByText("Preso, ora non nota")).toBeVisible();

  // Vitamin D had 3 doses and one went: 2 left, shown in «I tuoi integratori» (once per supplement).
  await expect(page.getByText("Scorta: 2 dosi")).toBeVisible();
  await expect(page.getByText("Scorta: 40 dosi")).toBeVisible(); // Creatine untouched
  await shot(page, "supplements-late");
  expect(errors).toEqual([]);
});

test("supplements: create, edit and delete in a sheet (its own address), with undo", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/checkin/supplements");
  await expect(page.getByRole("heading", { name: "Nessun integratore" })).toBeVisible();
  await measure(page, "empty");
  await shot(page, "supplements-empty");

  await page.getByRole("link", { name: "Aggiungi il primo" }).click();
  await expect(page).toHaveURL(/\?sheet=new$/);
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await measure(page, "sheet");
  await shot(page, "supplements-sheet");
  await sheet.getByRole("button", { name: "Aggiungi", exact: true }).click();
  await expect(sheet.getByRole("alert")).toContainText("Scrivi un nome");

  await sheet.getByLabel("Nome").fill("Magnesio");
  await sheet.getByLabel("Dose").fill("2 capsule");
  await sheet.getByRole("button", { name: "Prima di dormire" }).click();
  await sheet.getByLabel("Orario preciso").fill("9");
  await sheet.getByLabel("Orario preciso").press("Enter");
  await expect(sheet.getByRole("button", { name: "09:00" })).toHaveAttribute("aria-pressed", "true");
  await sheet.getByLabel("Scorta (dosi)").fill("30");
  await sheet.getByRole("button", { name: "Aggiungi", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/checkin\/supplements$/);

  // Two clock-time doses today: 09:00 and the one before bed (22:30); it is listed, and it is in «I tuoi integratori».
  await expect(page.getByRole("region", { name: /^09:00/ }).getByText("Magnesio")).toBeVisible();
  await expect(page.getByRole("region", { name: "22:30 · Prima di dormire" }).getByText("Magnesio")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("link", { name: "Modifica Magnesio" })).toBeVisible();

  // Edit.
  await page.getByRole("link", { name: "Modifica Magnesio" }).click();
  await expect(page).toHaveURL(/\?sheet=[0-9a-f-]+$/);
  await page.getByRole("dialog").getByLabel("Scorta (dosi)").fill("12");
  await page.getByRole("dialog").getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Scorta: 12 dosi")).toBeVisible();

  // Delete in two steps, then undo.
  await page.getByRole("link", { name: "Modifica Magnesio" }).click();
  const again = page.getByRole("dialog");
  await again.getByRole("button", { name: "Elimina", exact: true }).click();
  await expect(again.getByText(/Eliminare «Magnesio»/)).toBeVisible();
  await again.getByRole("button", { name: "Elimina", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Nessun integratore" })).toBeVisible();
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(page.getByRole("link", { name: "Modifica Magnesio" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("supplements: the empty Today says nothing and the Check-in invites to add the first", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Oggi" })).toBeVisible();
  await page.waitForTimeout(400);
  await expect(page.getByRole("link", { name: /Integratori/ })).toHaveCount(0);
  await page.goto("/checkin");
  await expect(page.getByRole("link", { name: "Aggiungi i tuoi integratori" })).toBeVisible();
});
