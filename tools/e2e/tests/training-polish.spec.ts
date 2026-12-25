import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { layoutProblems, rhythmProblems } from "./support/layout-checks";
import { noSidewaysScroll, smallTargets, watchErrors } from "./support/page-checks";

/*
  After a guided workout is saved the effort is asked with one tap (SNW-5601); Progress opens the running tests (SNW-5100). 390 / 820 / 1440.
  Pictures: E2E_SHOTS=<folder>. Run: E2E_PORT=5720 pnpm --filter @sinew/e2e test training-polish --trace off
*/
const DIR = process.env["E2E_SHOTS"];

async function look(page: Page, name: string): Promise<string[]> {
  await page.waitForTimeout(300);
  const found: string[] = [];
  if (!(await noSidewaysScroll(page))) found.push("scrolls sideways");
  for (const v of await axeViolations(page)) found.push(`axe ${v}`);
  for (const s of await smallTargets(page)) found.push(`small target ${s}`);
  for (const s of await layoutProblems(page, { noNesting: true })) found.push(s);
  for (const s of await rhythmProblems(page)) found.push(`rhythm ${s}`);
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${test.info().project.name}-${name}.png`, fullPage: true });
  return found;
}

test("the effort is asked after saving a guided workout, in one tap, and is kept", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await page.goto("/workout");
  await page.getByRole("radio", { name: "Script" }).check({ force: true });
  await page.getByLabel("Script dell'allenamento").fill("1x5 Squat 60kg");
  await page.getByRole("button", { name: "Avvia" }).click();
  await page.getByRole("button", { name: "Inizia" }).click();
  await page.getByRole("button", { name: "Fatto" }).click();
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByText("Allenamento salvato")).toBeVisible();
  await expect(page.getByRole("button", { name: "Torna a Oggi" })).toBeVisible();
  expect(await look(page, "effort-ask")).toEqual([]);
  await page.getByRole("button", { name: "7", exact: true }).click();
  await expect(page.getByRole("button", { name: "7", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(await look(page, "effort-chosen")).toEqual([]);
  await page.goto("/training/log");
  await page.locator('a[href*="/training/log/session/"]').first().click();
  await expect(page.getByLabel("Sforzo della seduta (RPE)")).toHaveValue("7");
  expect(errors).toEqual([]);
});

test("Progress has a door to the running tests", async ({ page }) => {
  await page.goto("/progress");
  await page.getByRole("link", { name: "Apri i test di corsa" }).click();
  await expect(page).toHaveURL(/\/progress\/runtests$/);
});
