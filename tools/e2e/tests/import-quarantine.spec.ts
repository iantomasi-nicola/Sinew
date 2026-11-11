import { expect, test, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { FAKE_KEY, legacyBackup } from "./support/legacy-backup";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Settings of the old Engine and the quarantine screen, on a SYNTHETIC backup (made-up names and numbers).
  Day types worked out by hand (70 kg, maintain, the old default schedule): the week averages 2360 kcal, protein 126 g,
  carbs 314 g, fat 67 g; the Strength type alone is 2247 kcal. Before the import the person typed a limit of 2000 kcal in
  Meals, so the target of the file is a CONFLICT (edited in Sinew): their number stays until they choose.
*/

function backup(): Buffer {
  const data = JSON.parse(legacyBackup().toString("utf8")) as Record<string, unknown>;
  data["settings"] = {
    onboarded: true,
    intervals: { athlete: "i0", key: FAKE_KEY },
    weight: 70,
    goal: "maintain",
    types: [
      { id: "rest", name: "Riposo", p: 126, c: 175, f: 70 },
      { id: "strength", name: "Forza", p: 140, c: 280, f: 63 },
      { id: "endurance", name: "Resistenza", p: 112, c: 420, f: 63 },
      { id: "hybrid", name: "Ibrido", p: 126, c: 350, f: 63 },
    ],
    intensity: [{ name: "Easy", pct: -8 }, { name: "Moderate", pct: 0 }, { name: "Hard", pct: 10 }, { name: "Max", pct: 20 }],
    carbShare: 80,
    schedule: { mon: { t: "strength", i: 1 }, tue: { t: "endurance", i: 1 }, wed: { t: "rest", i: 1 }, thu: { t: "strength", i: 2 }, fri: { t: "hybrid", i: 1 }, sat: { t: "endurance", i: 2 }, sun: { t: "rest", i: 1 } },
    meals: [{ id: "lunch", name: "Pranzo", on: true, share: 40, kind: "m" }],
    diet: { vegetarian: false, vegan: false },
    avoid: ["pesce"],
    cuisines: ["Italiana"],
    variety: 2,
  };
  return Buffer.from(JSON.stringify(data));
}

const choose = async (page: Page) => page.locator('input[type="file"]').setInputFiles({ name: "engine-backup-2026-10-05.json", mimeType: "application/json", buffer: backup() });
const fact = (page: Page, label: string) => page.getByText(label, { exact: true }).locator("xpath=following-sibling::*[1]");

async function checkPage(page: Page, name: string): Promise<void> {
  expect(await noSidewaysScroll(page), `${name}: sideways scroll`).toBe(true);
  expect(await axeViolations(page), `${name}: axe`).toEqual([]);
  expect(await smallTargets(page), `${name}: small targets`).toEqual([]);
  await shot(page, name);
}

async function importIt(page: Page): Promise<void> {
  await page.goto("/import");
  await choose(page);
  await page.getByRole("link", { name: "Continua" }).click();
  await page.getByRole("button", { name: /^Importa \d+ record$/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Importazione completata" })).toBeVisible();
}

test("settings are chosen in the preview, the rest waits in labelled groups, a conflict is decided, an ignored row stays ignored", async ({ page }) => {
  const errors = watchErrors(page);

  // The person already typed a daily limit in Meals.
  await page.goto("/meals?view=day&sheet=targets");
  await page.getByRole("region", { name: "Energia (kcal)" }).getByRole("textbox", { name: "Massimo" }).fill("2000");
  await page.getByRole("button", { name: "Salva i limiti" }).click();
  await expect(page.getByText("Limiti salvati.")).toBeVisible();

  // Preview: the targets are offered with their numbers, nothing is taken in silence.
  await page.goto("/import");
  await choose(page);
  await expect(page).toHaveURL(/\/import\/preview$/);
  await expect(page.getByText("Obiettivo giornaliero di Engine")).toBeVisible();
  await expect(page.getByText(/2\.?360 kcal · P 126 g · C 314 g · G 67 g/)).toBeVisible();
  await expect(page.getByText(/2\.?247 kcal · P 140 g · C 280 g · G 63 g/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Scelto" })).toHaveCount(1);
  await expect(page.getByText("Preferenze alimentari")).toBeVisible();
  await checkPage(page, "iq-1-preview");

  await page.getByRole("link", { name: "Continua" }).click();
  await expect(page.getByText(/L'obiettivo giornaliero scelto diventa quello di Sinew/)).toBeVisible();
  await page.getByRole("button", { name: /^Importa \d+ record$/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Importazione completata" })).toBeVisible();
  await expect(fact(page, "In conflitto, lasciati")).toHaveText("1");
  await checkPage(page, "iq-2-report");

  // The quarantine screen.
  await page.getByRole("link", { name: "Rivedi la quarantena e i conflitti" }).click();
  await expect(page).toHaveURL(/\/settings\/import\/quarantine$/);
  await expect(page.getByRole("heading", { name: "Conflitti" })).toBeVisible();
  await expect(page.getByText("Modificato in Sinew").first()).toBeVisible();
  await expect(page.getByText("Preferenze alimentari").first()).toBeVisible();
  await expect(page.getByText(/Cosa fare: Restano qui finché Sinew non ha il campo/)).toBeVisible();
  await checkPage(page, "iq-3-quarantine");

  // One piece downloaded: JSON, the original row, no key.
  const group = page.getByRole("listitem").filter({ hasText: "Preferenze alimentari" }).first();
  await group.locator("summary").filter({ hasText: "Righe" }).click();
  const [file] = await Promise.all([page.waitForEvent("download"), group.getByRole("button", { name: "Scarica come JSON" }).first().click()]);
  const { readFile } = await import("node:fs/promises");
  const text = await readFile((await file.path()) ?? "", "utf8");
  expect(JSON.parse(text)).toMatchObject({ kind: "sinew-legacy-quarantine-row", path: "settings#preferences" });
  expect(text).not.toContain(FAKE_KEY);
  await checkPage(page, "iq-4-rows");

  // Ignore that row; it stays gone after a reload.
  await group.getByRole("button", { name: "Ignora", exact: true }).first().click();
  await expect(page.getByText("Ignorate 1 righe.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Preferenze alimentari")).toHaveCount(0);

  // The conflict: take Engine's version; Meals shows its number.
  await page.getByRole("button", { name: "Prendi quello di Engine" }).click();
  await expect(page.getByText("Preso quello di Engine.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Conflitti" })).toHaveCount(0);
  await page.goto("/meals?view=day&sheet=targets");
  await expect(page.getByRole("region", { name: "Energia (kcal)" }).getByRole("textbox", { name: "Massimo" })).toHaveValue("2360");

  // Importing the same file again: no conflict, and the ignored row does not come back.
  await importIt(page);
  await expect(fact(page, "In conflitto, lasciati")).toHaveText("0");
  await expect(fact(page, "Nuove righe in quarantena")).toHaveText("0");
  await page.goto("/settings/import/quarantine");
  await expect(page.getByRole("heading", { name: "Conflitti" })).toHaveCount(0);
  await expect(page.getByText("Preferenze alimentari")).toHaveCount(0);
  await checkPage(page, "iq-5-after");
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});

test("with nothing to review the screen says so, offline too", async ({ page, context }) => {
  await page.goto("/settings/import/quarantine");
  await expect(page.getByText("Niente da rivedere")).toBeVisible();
  await checkPage(page, "iq-6-empty");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/settings/import/quarantine");
  await expect(page.getByText("Niente da rivedere")).toBeVisible();
  await context.setOffline(false);
});
