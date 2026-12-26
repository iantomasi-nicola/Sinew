import { loadAxe } from "./support/axe";
import { openChartTable, smallTargets } from "./support/page-checks";
import { pickDay } from "./support/pick-day";
import { expect, test, type Page } from "./support/test";
import { dayAt } from "./support/clock";

/** Page errors and console errors, so every test can assert the app stayed clean. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

const day = dayAt;

/** Synthetic weigh-ins: the week before averages 72.8 kg (73.0, 72.8, 72.6), the last week 72.2 kg (72.4, 72.2, 72.0, 72.2). */
const SERIES: readonly (readonly [number, string])[] = [
  [0, "72,2"],
  [-1, "72"],
  [-3, "72,2"],
  [-6, "72,4"],
  [-8, "72,6"],
  [-10, "72,8"],
  [-13, "73"],
];

async function record(page: Page, offset: number, weight: string): Promise<void> {
  if (offset !== 0) await pickDay(page.getByRole("main"), day(offset));
  await page.getByLabel("Peso (kg)").fill(weight);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Pesata salvata.")).toBeVisible();
}

async function recordAll(page: Page): Promise<void> {
  await page.goto("/checkin");
  await expect(page.getByRole("heading", { level: 1, name: "Check-in" })).toBeVisible();
  for (const [offset, weight] of SERIES) await record(page, offset, weight);
}

/** The recent weigh-ins: the rows of the first list in the «previous weigh-ins» section (older ones fold into a closed section). */
const historyRows = (page: Page) => page.getByRole("region", { name: "Pesate precedenti" }).getByRole("list").first().locator(":scope > li");

async function noSidewaysScroll(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
}

/** axe-core in the real page, colour contrast included. */
async function expectNoViolations(page: Page): Promise<void> {
  await loadAxe(page);
  const violations = await page.evaluate(async () => {
    const axe = (globalThis as unknown as { axe: { run: () => Promise<{ violations: { id: string; help: string; nodes: { target: unknown[] }[] }[] }> } }).axe;
    const result = await axe.run();
    return result.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(" | ")})`);
  });
  expect(violations).toEqual([]);
}

/** Every control is a 44 px target (a row whose title is a stretched button counts as that row): the shared measure of support/page-checks.ts. */
async function expectTouchTargets(page: Page): Promise<void> {
  expect(await smallTargets(page)).toEqual([]);
}

async function shot(page: Page, name: string, info: { project: { name: string } }): Promise<void> {
  const dir = process.env["SHOTS_DIR"];
  if (dir !== undefined) await page.screenshot({ path: `${dir}/${info.project.name}-${name}.png`, fullPage: true });
}

test("weigh-ins typed one by one persist after a reload and the trend is the hand-computed one", async ({ page }, info) => {
  const errors = watchErrors(page);
  await recordAll(page);
  await shot(page, "checkin-filled", info);
  await expect(historyRows(page)).toHaveCount(7);

  await page.reload();
  await expect(historyRows(page)).toHaveCount(7);
  await expect(historyRows(page).first()).toContainText("72,2 kg");
  await expect(historyRows(page).first()).toContainText("Digitato");
  await expect(historyRows(page).last()).toContainText("73 kg");

  await page.goto("/progress");
  await expect(page.getByRole("heading", { level: 1, name: "Progressi" })).toBeVisible();
  const weight = page.getByRole("heading", { name: "Peso", exact: true }).locator("xpath=ancestor::section[1]");
  // Mean of 72.4, 72.2, 72.0, 72.2 = 72.2; the week before 72.8; the week moved by -0.6.
  await expect(weight.locator("dt", { hasText: "Media degli ultimi 7 giorni" }).locator("+ dd")).toContainText("72,2 kg");
  await expect(weight.locator("dt", { hasText: "Sulla settimana prima" }).locator("+ dd")).toHaveText("−0,6 kg");
  await expect(weight.locator("dt", { hasText: "Giorni con una pesata" }).locator("+ dd")).toHaveText("7 su 30");
  await expect(weight.locator("svg[role='img']")).toBeVisible();
  await openChartTable(weight);
  const tableRows = weight.getByRole("table", { name: /Peso e media di 7 giorni/ }).locator("tbody tr");
  await expect(tableRows.last().locator("td")).toHaveText(["72,2", "72,2"]);
  await shot(page, "progress-daily", info);

  await weight.getByRole("radio", { name: "Settimana", exact: true }).click();
  await openChartTable(weight);
  await expect(weight.getByRole("table", { name: /Variazione del peso settimana per settimana/ }).locator("tbody tr").last().locator("td")).toHaveText("−0,6");
  await shot(page, "progress-weekly", info);

  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test("a weigh-in can be corrected, deleted and brought back, and keeps the source", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/checkin");
  await record(page, 0, "71,5");
  await page.getByLabel("Peso (kg)").fill("71,3");
  await page.getByRole("button", { name: "Correggi", exact: true }).first().click();
  await expect(page.getByText("Pesata corretta.")).toBeVisible();
  await expect(historyRows(page)).toHaveCount(1);
  await expect(historyRows(page).first()).toContainText("71,3 kg");

  await page.getByRole("button", { name: "Elimina", exact: true }).first().click();
  await expect(page.getByText("Pesata eliminata.")).toBeVisible();
  await expect(historyRows(page)).toHaveCount(0);
  await page.reload();
  await expect(historyRows(page)).toHaveCount(0);

  await page.getByLabel("Peso (kg)").fill("71,3");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(page.getByText(/tutto com'era prima/)).toBeVisible();
  await expect(historyRows(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the form is kept as a draft, and Enter saves from the keyboard", async ({ page }) => {
  await page.goto("/checkin");
  await page.getByLabel("Peso (kg)").fill("70,6");
  await page.getByLabel("Nota").fill("a digiuno");
  await page.reload();
  await expect(page.getByText("Ho ripreso quello che stavi scrivendo.")).toBeVisible();
  await expect(page.getByLabel("Peso (kg)")).toHaveValue("70,6");
  await expect(page.getByLabel("Nota")).toHaveValue("a digiuno");
  await page.getByLabel("Peso (kg)").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Pesata salvata.")).toBeVisible();
  await expect(historyRows(page).first()).toContainText("70,6 kg");
  await expect(historyRows(page).first()).toContainText("a digiuno");
  // The next morning's form is filled in with the last weight: one tap.
  await pickDay(page.getByRole("main"), day(-1));
  await expect(page.getByLabel("Peso (kg)")).toHaveValue("70,6");
  await expect(page.getByText(/Precompilato con l'ultima pesata/)).toBeVisible();
});

test("energy: the profile gives the resting energy, the observed need waits for enough data, and 'how' is closed", async ({ page }, info) => {
  const errors = watchErrors(page);
  await recordAll(page);
  await page.goto("/energy");
  await expect(page.getByRole("heading", { level: 1, name: "Energia" })).toBeVisible();
  await expect(page.getByText(/Inserisci altezza, nascita e sesso/)).toBeVisible();
  await expect(page.getByText(/Servono almeno 14 giorni di dati/)).toBeVisible();
  await page.getByRole("link", { name: "A riposo (RMR)" }).click();
  await expect(page).toHaveURL("/energy/profile");

  const born = day(0).replace(/^\d{4}/, String(Number(day(0).slice(0, 4)) - 30));
  await page.getByRole("radio", { name: "Maschio", exact: true }).click();
  await page.getByLabel("Data di nascita").fill(born.endsWith("-02-29") ? born.replace("-29", "-28") : born);
  await page.getByLabel("Altezza (cm)").fill("178");
  await page.getByLabel(/Obiettivo: kcal/).fill("-300");
  await shot(page, "profile", info);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page).toHaveURL("/energy");
  // (49.94 * 72.2 + 2459.053 * 1.78 - 34.014 * 30 + 799.257 + 122.502) / 4.184 = 1884.35 for the 7-day mean weight of 72.2 kg.
  await expect(page.getByText(/^1884\s+kcal\/giorno$/)).toBeVisible();
  // The target waits for the observed need: the card shows how much data is missing, as two meters, instead of a sentence.
  await expect(page.getByRole("progressbar", { name: "Pesate" })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Giorni con i pasti segnati" })).toBeVisible();
  await expect(page.getByText("Servono i passi giornalieri")).toBeVisible();

  const how = page.locator("details", { hasText: "Come è calcolato" }).first();
  expect(await how.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
  await shot(page, "energy", info);
  await page.getByText("Come è calcolato", { exact: true }).click();
  await expect(page.getByText(/PMID 25275434/)).toBeVisible();
  await shot(page, "energy-how", info);

  // After a reload the profile is still there.
  await page.reload();
  await expect(page.getByText(/^1884\s+kcal\/giorno$/)).toBeVisible();
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test("the screens are accessible, reachable by keyboard and have touch-sized controls", async ({ page }) => {
  await recordAll(page);
  await expectNoViolations(page);
  await expectTouchTargets(page);
  await noSidewaysScroll(page);

  // Keyboard only: from the weight, Tab reaches fat, note and the save button, in that order.
  await page.goto("/checkin");
  await page.getByLabel("Peso (kg)").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Grasso corporeo (%)")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Nota")).toBeFocused();
  // Then the out-of-protocol switch, the folded wellness section (closed until opened, so save is one Tab away) and finally save (today has a weigh-in, so there is no skip button).
  await page.keyboard.press("Tab");
  await expect(page.getByRole("switch", { name: "Non a digiuno o non al mattino" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByText("Benessere del giorno")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("form").getByRole("button", { name: /^(Salva|Correggi)$/ })).toBeFocused();

  for (const path of ["/progress", "/energy", "/energy/profile"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoViolations(page);
    await expectTouchTargets(page);
    await noSidewaysScroll(page);
  }
});

test("works offline: weigh-ins typed without a network persist and show in the trend", async ({ page, context }) => {
  const errors = watchErrors(page);
  await page.goto("/checkin");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  // The screens load on demand: visit them once online so the service worker has them, as a person would.
  for (const path of ["/progress", "/energy", "/checkin"]) await page.goto(path);

  await context.setOffline(true);
  await page.goto("/checkin");
  await record(page, 0, "72,4");
  await record(page, -1, "72,6");
  await page.reload();
  await expect(historyRows(page)).toHaveCount(2);
  await page.goto("/progress");
  const weight = page.getByRole("heading", { name: "Peso", exact: true }).locator("xpath=ancestor::section[1]");
  // Mean of 72.4 and 72.6 = 72.5.
  await expect(weight.locator("dt", { hasText: "Media degli ultimi 7 giorni" }).locator("+ dd")).toContainText("72,5 kg");
  expect(errors.filter((e) => !e.includes("net::ERR_INTERNET_DISCONNECTED"))).toEqual([]);
});

test("skip the day, wellness without a weight, and a body goal persist after a reload", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto("/checkin");
  await page.getByRole("button", { name: "Salta oggi" }).click();
  await expect(page.getByText("Giorno saltato: non registro nulla. Non è un dato mancante.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Annulla il salto" })).toBeVisible();
  await expectNoViolations(page);
  await expectTouchTargets(page);
  await noSidewaysScroll(page);
  await shot(page, "checkin-skipped", info);
  await page.getByRole("button", { name: "Annulla il salto" }).click();
  await expect(page.getByRole("button", { name: "Salta oggi" })).toBeVisible();

  await page.getByLabel("Peso (kg)").fill("");
  await page.getByText("Benessere del giorno").click();
  await page.getByLabel("Sonno (ore)").fill("7,5");
  await page.getByLabel("FC a riposo (bpm)").fill("52");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Benessere salvato.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Sonno (ore)")).toHaveValue("7,5");
  await expect(page.getByLabel("FC a riposo (bpm)")).toHaveValue("52");
  await expect(page.getByText("Inserito da te").first()).toBeVisible();
  await shot(page, "checkin-wellness", info);

  await record(page, 0, "72,2");
  await page.goto("/progress");
  const goals = page.getByRole("heading", { name: "Obiettivi", exact: true }).locator("xpath=ancestor::section[1]");
  await goals.getByText("Nuovo obiettivo").click();
  await goals.getByLabel("Peso obiettivo (kg)").fill("70");
  await goals.getByRole("button", { name: "Salva obiettivo" }).click();
  await expect(page.getByText("Obiettivo salvato.")).toBeVisible();
  await page.reload();
  await expect(goals.getByText("Partenza")).toBeVisible();
  // No height in the profile: the BMI is a row of the «Da completare» list that says so, not a card.
  await expect(page.getByRole("list", { name: "Da completare" }).getByRole("link", { name: "Indice di massa corporea (BMI)" })).toBeVisible();
  await expectNoViolations(page);
  await expectTouchTargets(page);
  await noSidewaysScroll(page);
  await shot(page, "progress-goals", info);
  expect(errors).toEqual([]);
});

test("steps can be typed in the check-in, persist after a reload (SNW-660)", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto("/checkin");
  await page.getByText("Benessere del giorno").click();
  await page.getByLabel("Passi del giorno").fill("1,5");
  await page.getByLabel("Peso (kg)").fill("72,2");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Digita un numero intero di passi")).toBeVisible();
  await page.getByLabel("Passi del giorno").fill("8.123");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Pesata salvata.")).toBeVisible();
  await page.reload();
  await page.getByText("Benessere del giorno").click();
  await expect(page.getByLabel("Passi del giorno")).toHaveValue("8123");
  await noSidewaysScroll(page);
  await expectTouchTargets(page);
  await shot(page, "checkin-steps", info);
  expect(errors).toEqual([]);
});
