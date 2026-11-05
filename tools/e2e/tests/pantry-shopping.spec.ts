import { expect, test, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { ids, kitchenBackup } from "./support/kitchen-backup";

/*
  Pantry and Shopping in a real browser, on the synthetic week of support/kitchen-backup.ts. The expected numbers below are
  worked out by hand from that data, not read from the app:

    pasta   plan 160 g (day 0, 2 servings) + 80 g (day 2, 1 serving) = 240 g; at home 100 g; missing 140 g -> 1 pack of 500 g -> 1,20 euro
    sauce   plan 200 g + 100 g = 300 g; at home 0 -> 1 pack of 400 g -> 1,50 euro
    eggs    plan 2 + 3 pieces = 120 g + 180 g = 300 g; at home 2 pieces = 120 g; missing 180 g -> 1 pack of 360 g -> 6 x 0,30 = 1,80 euro
    milk    plan 250 ml; at home 500 ml -> covered
    total   1,20 + 1,50 + 1,80 = 4,50 euro
    after buying the pasta: at home 100 + 500 = 600 g
*/

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

async function importBackup(page: Page, file: Buffer): Promise<void> {
  await page.goto("/settings/restore");
  await page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: file });
  await expect(page.getByText("Record nel file")).toBeVisible();
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fatto" })).toBeVisible();
}

/** Saves a screenshot to the folder named by E2E_SHOTS, when it is set (for looking at the screens by eye). */
async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env["E2E_SHOTS"];
  if (dir === undefined) return;
  await page.screenshot({ path: `${dir}/${test.info().project.name}-${name}.png`, fullPage: true });
}

const rowOf = (page: Page, name: string) => page.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) }).first();

/** Interactive elements smaller than the touch target (44 px), described. */
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("a[href], button, input, select, summary, textarea"))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.bottom <= 0) continue; // not drawn, or the skip link parked above the page
      const name = `${el.tagName.toLowerCase()} «${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}»`;
      if (r.height < 43.5) out.push(`${name} is ${String(Math.round(r.height))} px tall`);
      if (el.tagName !== "A" && el.tagName !== "INPUT" && r.width < 43.5) out.push(`${name} is ${String(Math.round(r.width))} px wide`);
    }
    return out;
  });
}

async function noSidewaysScroll(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
}

test("the list comes from the plan, a tick fills the pantry, and it all survives a reload and works offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());

  await page.goto("/shopping");
  await expect(page.getByRole("heading", { level: 1, name: "Lista della spesa" })).toBeVisible();
  await expect(rowOf(page, "Pasta di prova")).toContainText("1 confezione");
  await expect(rowOf(page, "Pasta di prova")).toContainText("500 g");
  await expect(rowOf(page, "Pasta di prova")).toContainText("1,20");
  await expect(rowOf(page, "Sugo di prova")).toContainText("1 confezione");
  await expect(rowOf(page, "Sugo di prova")).toContainText("400 g");
  await expect(rowOf(page, "Sugo di prova")).toContainText("1,50");
  await expect(rowOf(page, "Uova di prova")).toContainText("1 confezione");
  await expect(rowOf(page, "Uova di prova")).toContainText("360 g");
  await expect(rowOf(page, "Uova di prova")).toContainText("1,80");
  // The milk is fully covered by the pantry, so it is not in the list.
  await expect(page.getByRole("button", { name: "Comprato: Latte di prova" })).toHaveCount(0);
  await expect(page.getByText("Totale").locator("..")).toContainText("4,50");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  // The row links are stretched over the whole row (the name is its link), so only the other controls are measured.
  expect((await smallTargets(page)).filter((m) => !m.startsWith("a «"))).toEqual([]);
  await shot(page, "shopping");

  // Ticking with the keyboard: focus the button and press Enter.
  const buyPasta = page.getByRole("button", { name: "Comprato: Pasta di prova" });
  await buyPasta.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Comprato: Pasta di prova. È in dispensa.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Comprato: Pasta di prova" })).toHaveCount(0);
  await shot(page, "shopping-bought");

  // The pantry now holds 100 + 500 = 600 g of pasta.
  await page.goto("/pantry");
  await expect(rowOf(page, "Pasta di prova")).toContainText("600 g");
  await expect(rowOf(page, "Pasta di prova")).toContainText("Riservato dal piano: 240 g");
  await expect(rowOf(page, "Pasta di prova")).not.toContainText("Da comprare");
  await shot(page, "pantry");

  // After a reload everything is still there.
  await page.reload();
  await expect(rowOf(page, "Pasta di prova")).toContainText("600 g");
  await page.goto("/shopping");
  await expect(page.getByRole("button", { name: "Comprato: Sugo di prova" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Comprato: Pasta di prova" })).toHaveCount(0);
  await expect(page.getByText("Totale").locator("..")).toContainText("3,30");

  // Offline: the screens open from the installed app and a tick is saved on the device.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/shopping");
  await expect(page.getByRole("button", { name: "Comprato: Sugo di prova" })).toBeVisible();
  await page.getByRole("button", { name: "Comprato: Sugo di prova" }).click();
  await expect(page.getByRole("button", { name: "Comprato: Sugo di prova" })).toHaveCount(0);
  await page.goto("/pantry");
  await expect(rowOf(page, "Sugo di prova")).toContainText("400 g");
  await context.setOffline(false);

  expect(errors.filter((e) => !e.includes("net::ERR_INTERNET_DISCONNECTED") && !e.includes("Failed to load resource"))).toEqual([]);
});

test("undo brings the row back, again and again, and the purchases of today are still undoable after a reload", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/shopping");

  for (let round = 0; round < 2; round += 1) {
    await page.getByRole("button", { name: "Comprato: Uova di prova" }).click();
    await expect(page.getByRole("button", { name: "Comprato: Uova di prova" })).toHaveCount(0);
    await page.getByRole("button", { name: "Annulla", exact: true }).click();
    await expect(page.getByRole("button", { name: "Comprato: Uova di prova" })).toBeVisible();
    await expect(rowOf(page, "Uova di prova")).toContainText("1 confezione");
    await expect(rowOf(page, "Uova di prova")).toContainText("360 g");
    await expect(page.getByText("Totale").locator("..")).toContainText("4,50");
  }

  // Bought again and left bought: it is in «Comprati oggi», which undoes it even after a reload.
  await page.getByRole("button", { name: "Comprato: Uova di prova" }).click();
  await expect(page.getByRole("button", { name: "Comprato: Uova di prova" })).toHaveCount(0);
  await page.reload();
  await page.getByText("Comprati oggi (1)").click();
  await page.getByRole("button", { name: "Annulla l'acquisto di Uova di prova" }).click();
  await expect(page.getByRole("button", { name: "Comprato: Uova di prova" })).toBeVisible();
  await expect(page.getByText(/^Comprati oggi/)).toHaveCount(0);

  // The history of the pantry shows the three purchases, all undone, and the stock is the starting one again (2 eggs = 120 g).
  await page.goto(`/pantry/${ids.eggs}`);
  await expect(page.getByText("In casa").locator("+ dd")).toHaveText("120 g");
  await page.getByText(/^Storico \(/).click();
  await expect(page.getByText("· annullato")).toHaveCount(3);
  expect(errors).toEqual([]);
});

test("the pantry corrects the stock with movements, wastes, and undoes from the history", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/pantry");
  await rowOf(page, "Pasta di prova").getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: "Pasta di prova" })).toBeVisible();
  await expect(page.getByText("In casa").locator("+ dd")).toHaveText("100 g");
  await shot(page, "pantry-food");

  // Counted 250 g where the ledger says 100 g, then 60 g: the stock follows each count.
  await page.getByRole("link", { name: "Ho contato" }).click();
  const count = page.getByRole("dialog");
  await count.getByLabel("Quantità").fill("250");
  await shot(page, "pantry-count");
  await count.getByRole("button", { name: "Aggiorna la scorta" }).click();
  await expect(count).toBeHidden();
  await expect(page.getByText("In casa").locator("+ dd")).toHaveText("250 g");
  await page.getByRole("link", { name: "Ho contato" }).click();
  await page.getByRole("dialog").getByLabel("Quantità").fill("60");
  await page.getByRole("dialog").getByRole("button", { name: "Aggiorna la scorta" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("In casa").locator("+ dd")).toHaveText("60 g");

  // Waste more than there is: refused in words. Waste 10 g: accepted.
  await page.getByRole("link", { name: "Spreco" }).click();
  const waste = page.getByRole("dialog");
  await waste.getByLabel("Quantità").fill("100");
  await waste.getByRole("button", { name: "Registra lo spreco" }).click();
  await expect(waste.getByText("Non puoi togliere più di quello che hai in casa.")).toBeVisible();
  await waste.getByLabel("Quantità").fill("10");
  await waste.getByRole("button", { name: "Registra lo spreco" }).click();
  await expect(waste).toBeHidden();
  await expect(page.getByText("In casa").locator("+ dd")).toHaveText("50 g");

  // History: stock-taking (the starting one) + two corrections + the waste = 4 movements; undo the waste.
  await page.getByText(/^Storico \(/).click();
  await expect(page.getByText(/^Storico \(4\)$/)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "pantry-history");
  await page.getByRole("button", { name: /^Annulla Spreco/ }).click();
  await expect(page.getByText("In casa").locator("+ dd")).toHaveText("60 g");

  await page.reload();
  await expect(page.getByText("In casa").locator("+ dd")).toHaveText("60 g");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(errors).toEqual([]);
});

test("extras and foods added by hand join the list, count in the total, and persist", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/shopping");
  await page.getByRole("link", { name: "Aggiungi alla lista" }).click();

  const extra = page.getByRole("dialog");
  await extra.getByRole("radio", { name: "Prodotto non alimentare" }).check({ force: true });
  await extra.getByLabel(/^Nome/).fill("Sacchetti per l'immondizia");
  await extra.getByLabel(/^Prezzo previsto/).fill("2,50");
  await extra.getByRole("button", { name: "Aggiungi prodotto" }).click();
  await expect(rowOf(page, "Sacchetti per l'immondizia")).toContainText("2,50");
  // 4,50 of food + 2,50 expected for the extra.
  await expect(page.getByText("Totale").locator("..")).toContainText("7,00");

  // 2 packs of milk by hand: 2000 ml wanted today + 250 ml planned, 500 ml at home -> 1750 missing -> 2 packs (2 l) = 2 x 1,20.
  await page.getByRole("link", { name: "Aggiungi alla lista" }).click();
  const food = page.getByRole("dialog");
  await food.getByLabel("Cerca un alimento").fill("latte");
  await food.getByRole("button", { name: "Latte di prova" }).click();
  await food.getByLabel("Quantità").fill("2");
  await food.getByLabel("Unità").selectOption("pack");
  await shot(page, "shopping-add");
  await food.getByRole("button", { name: "Aggiungi Latte di prova" }).click();
  await expect(rowOf(page, "Latte di prova")).toContainText("2 confezioni");
  await expect(rowOf(page, "Latte di prova")).toContainText("2 l");
  await expect(rowOf(page, "Latte di prova")).toContainText("2,40");
  await expect(rowOf(page, "Latte di prova")).toContainText("aggiunto a mano");
  await expect(page.getByText("Totale").locator("..")).toContainText("9,40");
  await shot(page, "shopping-added");

  await page.reload();
  await expect(rowOf(page, "Sacchetti per l'immondizia")).toBeVisible();
  await expect(rowOf(page, "Latte di prova")).toContainText("2 confezioni");
  await expect(rowOf(page, "Latte di prova")).toContainText("2 l");

  // Ticking the extra deletes it; the undo puts it back.
  await page.getByRole("button", { name: "Comprato: Sacchetti per l'immondizia" }).click();
  await expect(page.getByRole("button", { name: "Comprato: Sacchetti per l'immondizia" })).toHaveCount(0);
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(rowOf(page, "Sacchetti per l'immondizia")).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test("with an empty plan it says so, and with no prices it says the cost is unknown", async ({ page }) => {
  await importBackup(page, kitchenBackup({ withPlan: false, withPrices: false }));
  await page.goto("/shopping");
  await expect(page.getByRole("heading", { name: "La lista è vuota" })).toBeVisible();
  await expect(page.getByText("Costo non noto: aggiungi i prezzi.")).toBeVisible();
  await shot(page, "shopping-empty");
  expect(await axeViolations(page)).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
});

test("a price can be set from the row and the cost follows", async ({ page }) => {
  await importBackup(page, kitchenBackup({ withPrices: false }));
  await page.goto("/shopping");
  await expect(rowOf(page, "Pasta di prova")).toContainText("senza prezzo");
  await rowOf(page, "Pasta di prova").getByRole("link", { name: "Pasta di prova" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Prezzo in euro").fill("3");
  await sheet.getByRole("radio", { name: "a confezione" }).check({ force: true });
  await sheet.getByRole("button", { name: "Salva il prezzo" }).click();
  await expect(sheet.getByText("Prezzo salvato.")).toBeVisible();
  await sheet.getByRole("button", { name: "Chiudi" }).click();
  await expect(rowOf(page, "Pasta di prova")).toContainText("3,00");
  await expect(page.getByText("Mancano 2 prezzi: il totale è un minimo.")).toBeVisible();
  await shot(page, "shopping-price");
  await page.reload();
  await expect(rowOf(page, "Pasta di prova")).toContainText("3,00");
});

test("the screens are in English too", async ({ page }) => {
  await importBackup(page, kitchenBackup());
  await page.goto("/settings");
  await page.getByRole("radio", { name: "English" }).click();
  await page.goto("/shopping");
  await expect(page.getByRole("heading", { level: 1, name: "Shopping list" })).toBeVisible();
  await expect(rowOf(page, "Pasta di prova")).toContainText("1 pack");
  await expect(rowOf(page, "Pasta di prova")).toContainText("500 g");
  await expect(page.getByRole("button", { name: "Bought: Pasta di prova" })).toBeVisible();
});

test("what was really bought: two packs and the price paid go in, a partial purchase leaves the rest, and undo works", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/shopping");
  await rowOf(page, "Pasta di prova").getByRole("link", { name: "Pasta di prova" }).click();
  const form = page.getByRole("dialog");
  await expect(form).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  expect((await smallTargets(page)).filter((m) => !m.startsWith("a «"))).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
  await shot(page, "shopping-actual");

  // Two packs of 500 g paid 4,50: 1 kg more at home (100 + 1000 g), and 2,25 a pack is now the price.
  await form.getByLabel("Quantità comprata").fill("2");
  await form.getByLabel("Quanto hai pagato, in euro").fill("4,50");
  await form.getByRole("button", { name: "Registra l'acquisto" }).click();
  await expect(page.getByText("Comprato: Pasta di prova. È in dispensa.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Comprato: Pasta di prova" })).toHaveCount(0);
  await page.goto("/pantry");
  await expect(rowOf(page, "Pasta di prova")).toContainText("1,1 kg");

  // Sauce: only 100 g of the 300 g needed. The row stays, with what is still missing.
  await page.goto("/shopping");
  await rowOf(page, "Sugo di prova").getByRole("link", { name: "Sugo di prova" }).click();
  const sauce = page.getByRole("dialog");
  await sauce.getByLabel("Unità").selectOption("g");
  await sauce.getByLabel("Quantità comprata").fill("100");
  await sauce.getByRole("button", { name: "Registra l'acquisto" }).click();
  await expect(page.getByText("Comprato: Sugo di prova, ma non tutto. Ne manca ancora in lista.")).toBeVisible();
  await expect(rowOf(page, "Sugo di prova")).toContainText("la dispensa ne copre 100 g");
  await shot(page, "shopping-partial");
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(rowOf(page, "Sugo di prova")).toContainText("Servono 300 g");

  await page.reload();
  await expect(page.getByRole("button", { name: "Comprato: Pasta di prova" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the pantry: «Ho usato» takes stock off, the list can be ordered and filtered, and the choice survives a reload", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/pantry");
  await expect(rowOf(page, "Pasta di prova")).toContainText("Secondo il piano finisce il");
  expect(await axeViolations(page)).toEqual([]);
  // The row links are stretched over the whole row, so only the other controls are measured.
  expect((await smallTargets(page)).filter((m) => !m.startsWith("a «"))).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
  await shot(page, "pantry-view");

  const links = page.locator('a[href^="/pantry/"]');
  await page.getByLabel("Ordina").selectOption("quantity");
  await page.getByRole("button", { name: "Da comprare" }).click();
  await expect(links).toHaveCount(3);
  await expect(links.first()).toHaveText("Uova di prova");
  await page.reload();
  await expect(page.getByLabel("Ordina")).toHaveValue("quantity");
  await expect(page.getByRole("button", { name: "Da comprare" })).toHaveAttribute("aria-pressed", "true");
  await expect(links).toHaveCount(3);
  await page.getByRole("button", { name: "Da comprare" }).click();
  await page.getByLabel("Ordina").selectOption("az");

  await rowOf(page, "Pasta di prova").getByRole("link", { name: "Pasta di prova" }).click();
  await page.getByRole("link", { name: "Ho usato" }).click();
  const used = page.getByRole("dialog");
  await used.getByLabel("Quantità", { exact: true }).fill("30");
  await used.getByRole("button", { name: "Registra l'uso" }).click();
  await expect(used).toBeHidden();
  await expect(page.getByText("Consumo registrato.")).toBeVisible();
  await expect(page.getByText("In casa").locator("..")).toContainText("70 g");
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "pantry-used");
  expect(errors).toEqual([]);
});
