import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { layoutProblems, rhythmProblems, unevenRows } from "./support/layout-checks";
import { noSidewaysScroll, smallTargets, tallRowTitles, watchErrors } from "./support/page-checks";

/*
  The register of running tests (SNW-4601): logging one with and without an outcome, the old «test done» day of a device moving into the register, and the
  screen at 390 / 820 / 1440. Pictures: E2E_SHOTS=<folder>. Run: E2E_PORT=5550 pnpm --filter @sinew/e2e test run-tests --trace off
*/
const DIR = process.env["E2E_SHOTS"];

async function look(page: Page, name: string): Promise<string[]> {
  await page.waitForTimeout(300);
  const found: string[] = [];
  if (!(await noSidewaysScroll(page))) found.push("scrolls sideways");
  for (const v of await axeViolations(page)) found.push(`axe ${v}`);
  for (const s of await smallTargets(page)) found.push(`small target ${s}`);
  for (const s of await tallRowTitles(page)) found.push(`row title ${s}`);
  for (const s of await layoutProblems(page, { noNesting: true })) found.push(s);
  for (const s of await rhythmProblems(page)) found.push(`rhythm ${s}`);
  for (const s of await unevenRows(page)) found.push(`uneven ${s}`);
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${test.info().project.name}-${name}.png`, fullPage: true });
  return found;
}

test("log a test with and without an outcome, keep it after a reload, and the layout is clean", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/progress/runtests");
  await expect(page.getByRole("heading", { name: "Nessun test" })).toBeVisible();
  expect(await look(page, "empty")).toEqual([]);

  await page.getByRole("radio", { name: "10 km" }).check({ force: true });
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Test salvato." })).toBeVisible();

  await page.getByRole("radio", { name: "5 km" }).check({ force: true });
  await page.getByLabel("Tempo (mm:ss)").fill("21:30");
  await page.getByLabel("Distanza (km)").fill("5");
  await page.getByLabel("Nota").fill("Pista, vento debole");
  await page.getByRole("button", { name: "Salva" }).click();
  const list = page.getByRole("list", { name: "Storico" });
  // The write is done when the history shows it: only then is a reload a fair test of what was kept.
  await expect(list.getByText("21:30")).toBeVisible();
  await page.reload();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByText("21:30")).toBeVisible();
  await expect(list.getByText("Senza risultato")).toBeVisible();
  expect(await look(page, "filled")).toEqual([]);

  await page.getByLabel("Tempo (mm:ss)").fill("99:99");
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByText("Scrivi il tempo come mm:ss, per esempio 21:30")).toBeVisible();
  expect(await look(page, "error")).toEqual([]);
  expect(errors).toEqual([]);
});

test("the old «test done» day of this device moves into the register and the setting loses it", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("sinew.reminders", JSON.stringify({ supplements: false, checkin: null, runTest: { everyDays: 56, clock: "09:00", since: "2026-10-01" }, lastTest: "2026-10-01" })));
  await page.reload();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("sinew.reminders") ?? "{}").lastTest)).toBeUndefined();
  await page.goto("/progress/runtests");
  const list = page.getByRole("list", { name: "Storico" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByText("Altro")).toBeVisible();
  await expect(list.getByText("Senza risultato")).toBeVisible();
  await page.goto("/meals/reminders");
  await expect(page.getByText(/Ultimo test segnato/)).toBeVisible();
  expect(await look(page, "reminders")).toEqual([]);
});

test("edit a saved test: the form fills, the row changes, Undo puts the old one back (SNW-5101)", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/progress/runtests");
  await page.getByRole("radio", { name: "5 km" }).check({ force: true });
  await page.getByLabel("Tempo (mm:ss)").fill("21:30");
  await page.getByLabel("Nota").fill("Pista");
  await page.getByRole("button", { name: "Salva" }).click();
  const list = page.getByRole("list", { name: "Storico" });
  await expect(list.getByText("21:30")).toBeVisible();
  await page.getByRole("button", { name: /^Modifica/ }).click();
  await expect(page.getByLabel("Tempo (mm:ss)")).toHaveValue("21:30");
  expect(await look(page, "editing")).toEqual([]);
  await page.getByLabel("Tempo (mm:ss)").fill("21:05");
  await page.getByRole("button", { name: "Salva le modifiche" }).click();
  await expect(list.getByText("21:05")).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  expect(await look(page, "edited")).toEqual([]);
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(list.getByText("21:30")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the empty register is a titled empty state inside the history section (SNW-6901)", async ({ page }) => {
  await page.goto("/progress/runtests");
  const section = page.getByRole("region", { name: "Storico" });
  await expect(section.getByRole("heading", { name: "Nessun test" })).toBeVisible();
});
