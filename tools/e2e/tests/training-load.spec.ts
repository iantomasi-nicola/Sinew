import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { record } from "./support/kitchen-backup";
import { backupWith } from "./support/backup-file";
import { layoutProblems, rhythmProblems, sheetFieldGap, unevenRows } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, openChartTable, smallTargets, tallRowTitles, watchErrors } from "./support/page-checks";
import { ids, trainingBackup, weekDay } from "./support/training-backup";

/*
  The effort of a session and the load of the week (SCI-TR-07) on SYNTHETIC data, at 390 / 820 / 1440. Pictures: E2E_SHOTS=<folder>.

    E2E_SHOTS=/path/to/folder E2E_PORT=5600 pnpm --filter @sinew/e2e test training-load --trace off

  This week (trainingBackup): a run typed by hand of 60 min on Monday at 10:00, the same run read from intervals.icu (hidden), a guided workout
  of 30 min on Monday at 12:00. The four weeks before: 300, 420, 480 (partial: the
  backup already has a run of two Mondays ago with no effort) and 600.
*/
const DIR = process.env["E2E_SHOTS"];
const uuid = (n: number): string => `00000000-0000-4000-8000-${(0xe600 + n).toString(16).padStart(12, "0")}`;

function past(): Buffer {
  const run = (n: number, index: number, minutes: number) => record("activities", uuid(n), { id: uuid(n), source: "manual", sport: "running", day: weekDay(index), startMinute: 420, durationSeconds: minutes * 60 });
  const effort = (n: number, rpe: number) => record("session_efforts", uuid(n), { id: uuid(n), rpe });
  return backupWith([], [run(1, -28, 60), effort(1, 5), run(2, -20, 70), effort(2, 6), run(3, -13, 60), effort(3, 8), run(4, -7, 100), effort(4, 6)]);
}

const problems: string[] = [];
test.beforeEach(() => {
  problems.length = 0;
});

async function look(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(400);
  const where = `${test.info().project.name} ${name}`;
  if (!(await noSidewaysScroll(page))) problems.push(`${where}: scrolls sideways`);
  for (const v of await axeViolations(page)) problems.push(`${where}: axe ${v}`);
  for (const s of await smallTargets(page)) problems.push(`${where}: small target ${s}`);
  for (const s of await tallRowTitles(page)) problems.push(`${where}: row title ${s}`);
  for (const s of await layoutProblems(page, { noNesting: true })) problems.push(`${where}: ${s}`);
  for (const s of await rhythmProblems(page)) problems.push(`${where}: rhythm ${s}`);
  for (const s of await unevenRows(page)) problems.push(`${where}: uneven ${s}`);
  for (const s of await sheetFieldGap(page)) problems.push(`${where}: ${s}`);
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${test.info().project.name}-${name}.png`, fullPage: true });
}

test("effort of a session and load of the week", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors = watchErrors(page);
  await importBackup(page, trainingBackup({ withRecords: false }));
  const section = page.locator("section", { has: page.getByRole("heading", { name: "Carico della settimana" }) });

  // Sessions but no effort: how to start, no number.
  await page.goto("/training/log");
  await expect(section.getByText(/Apri una seduta e indica quanto è stata dura/)).toBeVisible();
  await look(page, "load-start");

  // The run: 60 min at 5 = 300, saved at once and still there after a reload.
  await page.goto(`/training/log/activity/${ids.manual}`);
  await page.getByLabel("Sforzo della seduta (RPE)").selectOption("5");
  await expect(page.getByText("sforzo 5 × 60 min")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Sforzo della seduta (RPE)")).toHaveValue("5");
  await expect(page.getByText(/^300 UA/)).toBeVisible();
  await look(page, "load-detail");

  await importBackup(page, past());
  await page.goto("/training/log");
  await expect(section.getByText("1 su 2")).toBeVisible();
  // The partial week stays out: (300 + 420 + 600) / 3 = 440, the vector of the registry.
  await expect(section.getByText("440 UA")).toBeVisible();
  await expect(section.getByText("3 su 4")).toBeVisible();
  await section.getByText("Settimana per settimana").click();
  await openChartTable(section);
  await expect(section.getByRole("table").getByRole("row")).toHaveCount(6);
  await expect(section.getByText(/^L'ultima settimana è in corso\. .*: manca lo sforzo/)).toBeVisible();
  await section.getByText("Come è calcolato").click();
  await look(page, "load-week");

  // The effort goes with the session when it is logged by hand.
  await page.goto("/training/log?sheet=add");
  await page.getByLabel("Durata (minuti)").fill("40");
  await page.getByLabel("Sforzo della seduta (RPE)").selectOption("7");
  await look(page, "load-sheet");
  await page.getByRole("button", { name: "Registra", exact: true }).click();
  // 300 + 7 x 40 = 580.
  await expect(section.getByText("580 UA")).toBeVisible();

  // The new parts in the two other palettes, contrast included.
  for (const palette of ["minimal", "vivid"]) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await page.goto("/training/log");
    await section.getByText("Settimana per settimana").click();
    await expect(section.getByText("Dati in tabella")).toBeVisible();
    await look(page, `load-week-${palette}`);
    await page.goto(`/training/log/activity/${ids.manual}`);
    await expect(page.getByText("sforzo 5 × 60 min")).toBeVisible();
    await look(page, `load-detail-${palette}`);
  }

  expect(errors).toEqual([]);
  expect(problems).toEqual([]);
});
