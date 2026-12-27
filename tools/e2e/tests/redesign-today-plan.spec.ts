import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { EXTRA } from "./support/fill-limits-data";
import { layoutProblems, squeezedRows } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, smallTargets } from "./support/page-checks";
import { todayBackup } from "./support/today-backup";

/*
  Pictures (E2E_SHOTS=<folder>) and measures of the redesigned Today and Meal Plan. The viewport is made tall for the picture so
  the fixed bars sit at the edges instead of in the middle of a full-page capture.

    E2E_SHOTS=/path E2E_PORT=5490 pnpm --filter @sinew/e2e test redesign-today-plan --trace off
*/
const DIR = process.env["E2E_SHOTS"];
const TALL: Record<string, number> = { phone: 1500, tablet: 1500, desktop: 1100 };

const SCREENS: readonly (readonly [string, string])[] = [
  ["today", "/"],
  ["mp-day", "/meals?view=day"],
  ["mp-week", "/meals?view=week"],
  ["mp-meal", "/meals?view=day&sheet=meal&slot=lunch"],
];

/** Photographs (when E2E_SHOTS is set) and measures every screen of the area; the measures fail on any problem found. */
async function shoot(page: Page, mode: string): Promise<void> {
  const project = test.info().project.name;
  const width = page.viewportSize()?.width ?? 390;
  await page.setViewportSize({ width, height: TALL[project] ?? 1200 });
  const problems: string[] = [];
  for (const [name, path] of SCREENS) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).or(page.getByRole("dialog")).first()).toBeVisible();
    await page.waitForTimeout(400);
    const tag = `${project} ${mode}/${name}`;
    if (!(await noSidewaysScroll(page))) problems.push(`${tag}: scrolls sideways`);
    for (const v of await axeViolations(page)) problems.push(`${tag}: axe ${v}`);
    for (const v of await smallTargets(page)) problems.push(`${tag}: small target ${v}`);
    for (const v of await layoutProblems(page)) problems.push(`${tag}: ${v}`);
    if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${mode}-${project}-${name}.png` });
  }
  expect(problems).toEqual([]);
}

test("measures and pictures without limits", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, todayBackup());
  await shoot(page, "nolimits");
});

test("measures and pictures with limits", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, todayBackup({ extra: EXTRA }));
  await shoot(page, "limits");
});

test("meal rows keep two levels: name and quantity, then figures and the one-tap check, never three lines with a widow", async ({ page }) => {
  await importBackup(page, todayBackup({ extra: EXTRA }));
  await page.goto("/meals?view=day");
  await expect(page.getByRole("heading", { name: "Colazione" })).toBeVisible();
  expect(await squeezedRows(page, "main section ul li")).toEqual([]);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Prossimo pasto" })).toBeVisible();
  expect(await squeezedRows(page, "main section ul li")).toEqual([]);
});

test("no limits yet: a compact invitation inside the panel, not a panel in the panel, with one gesture", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/meals?view=day");
  const title = page.getByRole("heading", { name: "Nessun limite impostato" });
  await expect(title).toBeVisible();
  const invite = await title.evaluate((el) => {
    const box = el.parentElement as HTMLElement;
    return { height: box.getBoundingClientRect().height, background: getComputedStyle(box).backgroundColor };
  });
  expect(invite.height).toBeLessThanOrEqual(150);
  expect(invite.background).toBe("rgba(0, 0, 0, 0)");
  await expect(page.getByRole("link", { name: "Imposta i limiti" })).toHaveCount(1);
});

test("the Day/Week selector is a compact control on every width and, on a phone, shares its row with «Riempi i buchi»", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/meals?view=day");
  const group = page.getByRole("radiogroup", { name: "Vista", exact: true });
  await expect(group).toBeVisible();
  const box = await group.boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(16 * 16);
  if ((page.viewportSize()?.width ?? 0) < 640) {
    const fill = await page.getByRole("link", { name: "Riempi i buchi" }).boundingBox();
    expect(Math.abs((fill?.y ?? 0) + (fill?.height ?? 0) / 2 - ((box?.y ?? 0) + (box?.height ?? 0) / 2)), "view and fill share a row").toBeLessThan(12);
  }
});

test("the week has the same named meal menu as the day, and no row of unnamed glyphs (SNW-1080)", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/meals?view=week");
  const today = page.locator("article[data-today]");
  await expect(today.getByRole("link", { name: /^Altre azioni: Colazione/ })).toBeVisible({ visible: true }).catch(() => undefined);
  await today.getByRole("link", { name: /^Altre azioni: Colazione/ }).focus();
  await expect(today.getByRole("link", { name: /^Altre azioni: Colazione/ })).toBeVisible();
  await expect(today.getByRole("button", { name: /^Copia: / })).toHaveCount(0);
});

test("Today: the secondary gestures of the meal panel start at the panel's own edge", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/");
  const link = page.getByRole("link", { name: "Ho mangiato altro" });
  await expect(link).toBeVisible();
  const edges = await page.evaluate(() => {
    const row = Array.from(document.querySelectorAll("main a")).find((a) => a.textContent?.trim() === "Ho mangiato altro");
    // The panel's own edge: where the text of its first row («Energia») starts, in the same section as the gesture.
    const energy = Array.from(row?.closest("section")?.querySelectorAll("*") ?? []).find((e) => e.childElementCount === 0 && e.textContent?.trim() === "Energia");
    return { dt: Math.round((energy?.getBoundingClientRect().left ?? -1) * 2) / 2, row: Math.round((row?.getBoundingClientRect().left ?? -2) * 2) / 2 };
  });
  expect(edges.row).toBe(edges.dt);
});
