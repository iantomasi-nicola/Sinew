import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { ids, kitchenBackup } from "./support/kitchen-backup";
import { rhythmProblems } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, smallTargets } from "./support/page-checks";
import { todayBackup } from "./support/today-backup";
import { trainingBackup } from "./support/training-backup";

/*
  Vertical rhythm of the whole app (gaps that are not spacing tokens, holes, empty boxes, orphan or detached section titles), measured on
  SYNTHETIC data at 390 / 820 / 1440, and the top bar that stays at the top of the window while the page scrolls.
  With E2E_SHOTS=<folder> the screens are photographed too:

    E2E_SHOTS=/path/to/folder E2E_PORT=5460 pnpm --filter @sinew/e2e test design-audit-rhythm --trace off
*/
const DIR = process.env["E2E_SHOTS"];

const SCREENS: readonly (readonly [string, string])[] = [
  ["today", "/"],
  ["foods", "/foods"],
  ["recipes", "/recipes"],
  ["mp-day", "/meals?view=day"],
  ["mp-week", "/meals?view=week"],
  ["pantry", "/pantry"],
  ["shopping", "/shopping"],
  ["checkin", "/checkin"],
  ["progress", "/progress"],
  ["energy", "/energy"],
  ["report", "/report"],
  ["calendar", "/calendar"],
  ["training", "/training"],
  ["log", "/training/log"],
  ["records", "/training/records"],
  ["more", "/more"],
  ["settings", "/settings"],
  ["intervals", "/intervals"],
  ["go", "/go"],
  ["mp-add", "/meals?view=day&sheet=add&slot=dinner"],
  ["mp-daysheet", "/meals?view=day&sheet=day"],
  ["mp-targets", "/meals?view=day&sheet=targets"],
  ["pantry-food", `/pantry/${ids.pasta}`],
];

async function settle(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 }).or(page.getByRole("dialog")).first()).toBeVisible();
  // A box still loading (a skeleton in its reserved room) is not a rhythm defect: wait for it, as a slow machine would otherwise be read as a gap.
  await expect(page.locator("[aria-busy='true']")).toHaveCount(0);
  await page.waitForTimeout(350);
}

test("vertical rhythm on every main screen, rich and empty", async ({ page }) => {
  test.setTimeout(480_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const project = test.info().project.name;
  const problems: string[] = [];
  const visit = async (mode: string): Promise<void> => {
    for (const [name, path] of SCREENS) {
      await page.goto(path);
      await settle(page);
      if (!(await noSidewaysScroll(page))) problems.push(`${project} ${mode}/${name}: scrolls sideways`);
      for (const p of await rhythmProblems(page)) problems.push(`${project} ${mode}/${name}: ${p}`);
      if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${project}-${mode}-${name}.png`, fullPage: true });
    }
  };
  await page.goto("/");
  await settle(page);
  await visit("empty");
  await importBackup(page, todayBackup());
  await importBackup(page, trainingBackup({ withRecords: true, withIntervals: true }));
  await visit("rich");
  if (problems.length > 0) console.log(`RHYTHM PROBLEMS (${String(problems.length)})\n${problems.join("\n")}`);
  expect(problems).toEqual([]);
});

test("the top bar stays at the top of the window while the plan scrolls, and is never drawn over the page", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/meals?view=day");
  await settle(page);
  const header = page.locator("header").first();
  for (const y of [0, 120, 400, 99999]) {
    await page.evaluate((v) => window.scrollTo(0, v), y);
    await page.waitForTimeout(150);
    const top = await header.evaluate((el) => Math.round(el.getBoundingClientRect().top));
    expect(top, `scrolled to ${String(y)}`).toBe(0);
  }
  // At rest the bar sits above the first block of the page, never over it.
  await page.evaluate(() => window.scrollTo(0, 0));
  const overlap = await page.evaluate(() => {
    const bar = document.querySelector("header")?.getBoundingClientRect();
    const first = document.querySelector("main h1")?.getBoundingClientRect();
    return bar === undefined || first === undefined ? 0 : bar.bottom - first.top;
  });
  expect(overlap).toBeLessThanOrEqual(0);
});

test("the day summary is compact: one big figure, three macro columns, one status line, no figure twice", async ({ page }) => {
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day&sheet=targets");
  await page.getByRole("region", { name: "Energia (kcal)" }).getByRole("textbox", { name: "Massimo" }).fill("400");
  await page.getByRole("region", { name: "Proteine (g)" }).getByRole("textbox", { name: "Minimo" }).fill("30");
  await page.getByRole("button", { name: "Salva i limiti" }).click();
  await expect(page.getByText("Limiti salvati.")).toBeVisible();
  await page.goto("/meals?view=day");
  await expect(page.getByRole("button", { name: "Segna mangiato" }).first()).toBeVisible();
  for (let left = await page.getByRole("button", { name: "Segna mangiato" }).count(); left > 0; left -= 1) {
    await page.getByRole("button", { name: "Segna mangiato" }).first().click();
    await expect(page.getByRole("button", { name: "Segna mangiato" })).toHaveCount(left - 1);
  }
  const card = page.getByRole("region", { name: "Obiettivi del giorno" });
  // What was eaten is said once, as «eaten / goal» on the one big energy figure and on each macro: no second table.
  await expect(card.locator('[data-key="kcal"]')).toContainText(/\d+ \/ 400 kcal/);
  await expect(page.getByRole("heading", { level: 1, name: "Piano pasti" })).toBeVisible();
  await page.waitForTimeout(300);
  // The status is said once: one verdict for the plan and what was eaten, which read the same.
  await expect(page.getByText("Sopra i limiti")).toHaveCount(1);
  // The three macros share the card's width evenly, side by side.
  const columns = await card.locator('[data-key="carbs"], [data-key="protein"], [data-key="fat"]').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
  expect(columns).toHaveLength(3);
  expect(Math.max(...columns) - Math.min(...columns)).toBeLessThanOrEqual(1);
  expect(await rhythmProblems(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${test.info().project.name}-mp-day-eaten.png`, fullPage: true });
});
