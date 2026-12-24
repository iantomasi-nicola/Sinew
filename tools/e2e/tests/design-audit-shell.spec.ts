import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { ATHLETE, fakeIcu, KEY } from "./support/fake-icu";
import { kitchenBackup } from "./support/kitchen-backup";
import { legacyBackupWithSettings } from "./support/legacy-backup";
import { importBackup, noSidewaysScroll, smallTargets } from "./support/page-checks";

/*
  The shell and the screens around it (More, Settings, Account, Restore, import, quarantine, intervals.icu, Scale, Style, Search,
  the empty first start) photographed on SYNTHETIC data at 390/820/1440 in each palette. Runs only when E2E_SHOTS names a folder:

    E2E_SHOTS=/path/to/folder E2E_PORT=5450 pnpm --filter @sinew/e2e test design-audit-shell --trace off

  Besides the pictures it notes what a picture cannot show: sideways scroll, axe violations, targets under 44 px.
*/
const DIR = process.env["E2E_SHOTS"];
const PALETTES = (process.env["E2E_PALETTES"] ?? "forest,minimal,vivid").split(",");
const problems: string[] = [];
// Every test starts clean: a worker that runs two tests of the file would otherwise carry the first one's problems into the second.
test.beforeEach(() => {
  problems.length = 0;
});

async function look(page: Page, name: string, palette: string): Promise<void> {
  await expect(page.locator("#main:not([aria-busy])")).toBeVisible();
  await page.waitForTimeout(300);
  const project = test.info().project.name;
  const label = `${project} ${palette} ${name}`;
  if (!(await noSidewaysScroll(page))) problems.push(`${label}: scrolls sideways`);
  for (const v of await axeViolations(page)) problems.push(`${label}: axe ${v}`);
  for (const s of await smallTargets(page)) problems.push(`${label}: small target ${s}`);
  await page.screenshot({ path: `${DIR ?? ""}/${project}-${palette}-${name}.png` });
  await page.screenshot({ path: `${DIR ?? ""}/${project}-${palette}-${name}-full.png`, fullPage: true });
}

const SCREENS: readonly (readonly [string, string])[] = [
  ["more", "/more"],
  ["settings", "/settings"],
  ["settings-ai", "/settings#ai-keys"],
  ["account", "/account"],
  ["account-link", "/account/link"],
  ["restore", "/settings/restore"],
  ["import", "/import"],
  ["quarantine", "/settings/import/quarantine"],
  ["icu-hub", "/intervals"],
  ["icu-connect", "/intervals/connect"],
  ["scale", "/settings/scale"],
  ["style", "/style"],
  ["go", "/go"],
  ["notfound", "/no-such-page"],
];

test("shell audit screenshots: first start (empty) and with data", async ({ page }) => {
  test.skip(DIR === undefined, "set E2E_SHOTS to take the audit screenshots");
  test.setTimeout(480_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await fakeIcu(page);

  // First start: nothing saved yet.
  for (const palette of PALETTES) {
    await page.goto("/");
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const [name, path] of [["empty-today", "/"], ...SCREENS] as const) {
      await page.goto(path);
      await look(page, `empty-${name}`, palette);
    }
  }

  // With data, and intervals.icu connected.
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
  await page.goto("/intervals/connect");
  await page.getByLabel("ID atleta").fill(ATHLETE);
  await page.getByLabel("Chiave API").fill(KEY);
  await page.getByRole("button", { name: "Salva e collega" }).click();
  await expect(page.getByText(/Ultimo aggiornamento/)).toBeVisible();
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const [name, path] of SCREENS) {
      await page.goto(path);
      await look(page, name, palette);
    }
    for (const [name, path] of [["icu-activities", "/intervals/activities"], ["icu-planned", "/intervals/planned"], ["icu-wellness", "/intervals/wellness"], ["icu-issues", "/intervals/issues"]] as const) {
      await page.goto(path);
      await look(page, name, palette);
    }
    await page.goto("/go");
    await page.getByRole("combobox").or(page.getByRole("searchbox")).or(page.getByRole("textbox")).first().fill("pa");
    await look(page, "go-query", palette);
    // The import flow.
    await page.goto("/import");
    await page.locator('input[type="file"]').setInputFiles({ name: "engine-backup.json", mimeType: "application/json", buffer: legacyBackupWithSettings() });
    await expect(page).toHaveURL(/\/import\/preview$/);
    await look(page, "import-preview", palette);
    await page.getByRole("link", { name: "Continua" }).click();
    await look(page, "import-confirm", palette);
    if (palette === PALETTES[0]) {
      await page.getByRole("button", { name: /^Importa \d+ record$/ }).click();
      await expect(page.getByRole("status").filter({ hasText: "Importazione completata" })).toBeVisible();
      await look(page, "import-report", palette);
    }
    await page.goto("/settings/import/quarantine");
    await look(page, "quarantine-filled", palette);
  }
  // Offline.
  await page.context().setOffline(true);
  await page.goto("/more").catch(() => undefined);
  await look(page, "offline-more", PALETTES[0] ?? "forest");
  expect(problems).toEqual([]);
});
