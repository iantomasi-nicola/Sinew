import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { dayAt, ids, kitchenBackup, record } from "./support/kitchen-backup";
import { columnHoles, longLines, stretchedRows } from "./support/layout-checks";
import { importBackup, noSidewaysScroll } from "./support/page-checks";

/*
  Layouts of the tablet (820) and the desktop (1440): not the phone stretched. Measured on the main routes of every destination,
  in the three palettes (axe) and with the numbers declared in layout-checks.ts:
    - no paragraph longer than MAX_LINE_CHARS characters per line;
    - no list row whose text and figure are further apart than MAX_ROW_GAP px;
    - no side-by-side columns whose heights differ by more than MAX_COLUMN_HOLE px;
    - the main column starts at the same left edge as the title; nothing scrolls sideways; axe is clean.

    E2E_PORT=5470 pnpm --filter @sinew/e2e test wide-layouts --trace off
  With E2E_SHOTS=<folder> it also writes the pictures.
*/
const DIR = process.env["E2E_SHOTS"];
const PALETTES = ["forest", "minimal", "vivid"];

const ROUTES: readonly (readonly [string, string])[] = [
  ["today", "/"],
  ["foods", "/foods"],
  ["recipes", "/recipes"],
  ["plan", "/meals"],
  ["plan-week", "/meals?view=week"],
  ["pantry", "/pantry"],
  ["pantry-food", `/pantry/${ids.pasta}`],
  ["shopping", "/shopping"],
  ["checkin", "/checkin"],
  ["progress", "/progress"],
  ["insights", "/progress/insights"],
  ["energy", "/energy"],
  ["training", "/training"],
  ["settings", "/settings"],
];

/** Layouts with a known hole, waiting for their fix: the id says where it is tracked. Anything else must be clean. */
const PENDING_HOLES: Readonly<Record<string, string>> = {
};

async function settle(page: Page): Promise<void> {
  await expect(page.locator("#main:not([aria-busy])")).toBeVisible();
  await page.waitForTimeout(300);
}

test("tablet and desktop layouts are measured, not stretched", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "the wide layouts are for tablet and desktop");
  test.setTimeout(240_000);
  // Thirty days of weigh-ins so Progress draws its weight chart: the hole beside it only shows with a chart.
  const weighIns = Array.from({ length: 30 }, (_, i) => record("weigh_ins", `00000000-0000-4000-8000-${(0xa100 + i).toString(16).padStart(12, "0")}`, { id: `00000000-0000-4000-8000-${(0xa100 + i).toString(16).padStart(12, "0")}`, day: dayAt(-i), weightKg: Math.round((80 - i * 0.04 + ((i * 7) % 5) / 10) * 10) / 10, source: "manual" }));
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true, extra: weighIns }));
  const problems: string[] = [];
  for (const [index, palette] of PALETTES.entries()) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const [name, path] of ROUTES) {
      await page.goto(path);
      await settle(page);
      const label = `${info.project.name} ${palette} ${name}`;
      if (!(await noSidewaysScroll(page))) problems.push(`${label}: scrolls sideways`);
      for (const v of await axeViolations(page)) problems.push(`${label}: axe ${v}`);
      if (index === 0) {
        for (const p of await longLines(page)) problems.push(`${label}: ${p}`);
        for (const p of await stretchedRows(page)) problems.push(`${label}: ${p}`);
        if (PENDING_HOLES[name] === undefined) for (const p of await columnHoles(page)) problems.push(`${label}: ${p}`);
        if (name === "progress") {
          // The weight chart fills the width its card gives it: it used to stop at 34 rem and leave an empty strip beside it (health charts, tablet).
          const short = await page.evaluate(() =>
            Array.from(document.querySelectorAll<HTMLElement>("main figure"))
              .filter((f) => f.querySelector("svg") !== null && f.parentElement !== null)
              .map((f) => Math.round((f.parentElement as HTMLElement).clientWidth - f.getBoundingClientRect().width))
              .filter((gap) => gap > 2),
          );
          if (short.length > 0) problems.push(`${label}: a chart is ${short.join("/")} px narrower than its card`);
        }
        if (name === "plan-week") {
          // The four meals of a day sit on one line, each in its own column, whatever the width (SNW-4908).
          const split = await page.evaluate(() =>
            Array.from(document.querySelectorAll<HTMLElement>('[class*="_weekDay_"]:not([data-empty])'))
              .map((d) => new Set(Array.from(d.querySelectorAll<HTMLElement>('[class*="_cell_"]')).map((c) => Math.round(c.getBoundingClientRect().top))).size)
              .filter((rows) => rows > 1),
          );
          if (split.length > 0) problems.push(`${label}: the meals of ${String(split.length)} day(s) wrap onto a second line`);
        }
        if (name === "training") {
          // A day without a session is one thin row (name and «Rest» side by side), not a card of two lines (SNW-4906).
          const tall = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('[class*="_weekDay_"][data-empty]')).map((d) => Math.round(d.getBoundingClientRect().height)).filter((h) => h > 60));
          if (tall.length > 0) problems.push(`${label}: empty days are ${tall.join("/")} px tall, a row is at most 60`);
        }
        // The first block of the page starts where the title starts.
        const edges = await page.evaluate(() => {
          const h1 = document.querySelector("main h1")?.getBoundingClientRect().left ?? 0;
          const main = document.querySelector("main")?.firstElementChild;
          const first = Array.from(main?.children ?? []).find((c, i) => i > 0 && c.getBoundingClientRect().height > 0 && getComputedStyle(c).position !== "fixed");
          return { h1, first: first?.getBoundingClientRect().left ?? h1 };
        });
        if (Math.abs(edges.h1 - edges.first) > 1) problems.push(`${label}: first block starts at ${Math.round(edges.first)}, the title at ${Math.round(edges.h1)}`);
      }
      if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${info.project.name}-${palette}-${name}.png`, fullPage: true });
    }
  }
  expect(problems).toEqual([]);
});
