import { expect, test, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { kitchenBackup } from "./support/kitchen-backup";

/*
  The supermarket mode and the replace sheet, in a real browser, on the synthetic week of support/kitchen-backup.ts
  (list: pasta 1,20 · sauce 1,50 · eggs 1,80, see pantry-shopping.spec.ts for the arithmetic).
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

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env["E2E_SHOTS"];
  if (dir === undefined) return;
  await page.screenshot({ path: `${dir}/${test.info().project.name}-${name}.png`, fullPage: true });
}

async function noSidewaysScroll(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
}

/** Controls other than the row buttons that are smaller than the touch target; the row buttons are measured by their whole row. */
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("a[href], button, input, select, summary, textarea"))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.bottom <= 0) continue;
      const name = `${el.tagName.toLowerCase()} «${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}»`;
      if (el.hasAttribute("aria-pressed")) {
        // The whole row answers: it is tall enough and its centre belongs to the button.
        const row = el.closest("li");
        const box = row?.getBoundingClientRect();
        if (row === null || box === undefined) continue;
        if (box.height < 55.5) out.push(`${name} row is ${String(Math.round(box.height))} px tall`);
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        if (hit !== el) out.push(`${name} does not own the centre of its row`);
        continue;
      }
      if (el.tagName === "A" && el.closest("li") !== null) continue;
      if (r.height < 43.5) out.push(`${name} is ${String(Math.round(r.height))} px tall`);
      if (el.tagName !== "A" && el.tagName !== "INPUT" && r.width < 43.5) out.push(`${name} is ${String(Math.round(r.width))} px wide`);
    }
    return out;
  });
}

test("at the supermarket: big rows, a tap fills the cart, it works offline, and finishing shows what it came to", async ({ page, context }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());

  await page.goto("/shopping");
  await page.getByRole("link", { name: "Al supermercato" }).click();
  await expect(page).toHaveURL(/\/shopping\/store$/);
  await expect(page.getByRole("heading", { level: 1, name: "Al supermercato" })).toBeVisible();
  await expect(page.getByText("0 nel carrello, 3 da prendere")).toBeVisible();
  await expect(page.getByRole("button", { name: "Uova di prova" })).toHaveAttribute("aria-pressed", "false");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "store");

  // A tap is a purchase: it goes to the cart and survives a reload.
  await page.getByRole("button", { name: "Pasta di prova" }).click();
  await expect(page.getByText("1 nel carrello, 2 da prendere")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Rimetti in lista: Pasta di prova" })).toHaveAttribute("aria-pressed", "true");
  await shot(page, "store-cart");

  // Offline: another tap is saved on the device; a tap on a cart row puts it back.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/shopping/store");
  await page.getByRole("button", { name: "Sugo di prova" }).click();
  await expect(page.getByText("2 nel carrello, 1 da prendere")).toBeVisible();
  await page.getByRole("button", { name: "Rimetti in lista: Sugo di prova" }).click();
  await expect(page.getByText("1 nel carrello, 2 da prendere")).toBeVisible();
  await page.getByRole("button", { name: "Sugo di prova" }).click();
  await context.setOffline(false);

  // Finish: what was bought (pasta 1,20 + sauce 1,50), what is left (eggs).
  await page.getByRole("link", { name: "Finisci la spesa" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("Comprati (2)");
  await expect(sheet).toContainText("Restano in lista (1)");
  await expect(sheet).toContainText("2,70");
  expect(await axeViolations(page)).toEqual([]);
  await shot(page, "store-finish");
  await sheet.getByRole("button", { name: "Torna alla lista" }).click();
  await expect(page).toHaveURL(/\/shopping$/);
  await expect(page.getByText("Comprati oggi (2)")).toBeVisible();

  expect(errors.filter((e) => !e.includes("net::ERR_INTERNET_DISCONNECTED") && !e.includes("Failed to load resource"))).toEqual([]);
});

test("replace a product: the sheet says what changes before it does anything", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/shopping");

  await page.getByRole("link", { name: "Uova di prova" }).click();
  await page.getByRole("link", { name: "Sostituisci con…" }).click();
  await expect(page).toHaveURL(/sheet=replace/);
  const sheet = page.getByRole("dialog", { name: "Sostituisci Uova di prova" });
  await expect(sheet).toContainText("Il piano ha questo alimento in 2 pasti dei prossimi giorni.");
  await expect(sheet.getByRole("radio", { name: "Cambia anche il piano (2 pasti)" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: /Sostituisci con/ })).toBeDisabled();
  expect(await axeViolations(page)).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
  await shot(page, "replace");
  await sheet.getByRole("button", { name: "Chiudi" }).click();
  await expect(page).toHaveURL(/\/shopping$/);

  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});

test("a new product written by hand from the replace sheet comes back to the list already chosen", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/shopping");
  await page.getByRole("link", { name: "Uova di prova" }).click();
  await page.getByRole("link", { name: "Sostituisci con…" }).click();
  await page.getByRole("dialog", { name: "Sostituisci Uova di prova" }).getByRole("link", { name: "Scrivilo a mano" }).click();
  await expect(page).toHaveURL(/\/foods\/new\?back=/);
  await page.getByLabel("Nome", { exact: true }).fill("Uova nuove di prova");
  await page.getByLabel("Energia (kcal)").fill("143");
  await page.getByLabel("Proteine (g)").fill("12.5");
  await page.getByLabel("Carboidrati (g)").fill("0.7");
  await page.getByLabel("Grassi (g)", { exact: true }).fill("9.5");
  await page.getByLabel("Un pezzo").fill("60");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page).toHaveURL(/\/shopping\?.*sheet=replace.*pick=/);
  const sheet = page.getByRole("dialog", { name: "Sostituisci Uova di prova" });
  await expect(sheet.getByRole("button", { name: "Sostituisci con Uova nuove di prova" })).toBeEnabled();
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});
