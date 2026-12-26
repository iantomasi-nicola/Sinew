import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { dayAt, ids, record } from "./support/kitchen-backup";
import { layoutProblems, leftEdges } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, smallTargets, tallRowTitles } from "./support/page-checks";
import { todayBackup } from "./support/today-backup";

/*
  Design audit of Today and Food (foods, recipes, Meal Plan, Pantry, Shopping): every route and sheet of the area on rich
  AND empty synthetic data, photographed (when E2E_SHOTS names a folder) and measured. The measurements fail when sister
  screens disagree on the page's left edge, a block starts off the title's edge, a type size is off the token scale, rows of
  one list differ in height, a figure is written twice on one screen, text is cut or left alone on a line, a target is under
  44 px or the page scrolls sideways.

    E2E_SHOTS=/path/to/folder E2E_PORT=5430 pnpm --filter @sinew/e2e test design-audit-oggi-cibo --trace off
*/
const DIR = process.env["E2E_SHOTS"];
const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const WEEK = dayAt(0);

const SCREENS: readonly (readonly [string, string])[] = [
  ["today", "/"],
  ["foods", "/foods"],
  ["food-edit", `/foods/${ids.pasta}`],
  ["food-new", "/foods/new"],
  ["food-off", "/foods/off"],
  ["food-photo", "/foods/photo"],
  ["recipes", "/recipes"],
  ["recipe-edit", `/recipes/${uuid(20)}`],
  ["recipe-new", "/recipes/new"],
  ["recipe-import", "/recipes/import"],
  ["mp-day", "/meals?view=day"],
  ["mp-week", "/meals?view=week"],
  ["mp-week-library", "/meals?view=week&library=1"],
  ["mp-add", "/meals?view=day&sheet=add&slot=dinner"],
  ["mp-item", `/meals?view=day&sheet=item&item=${uuid(30)}`],
  ["mp-eat", `/meals?view=day&sheet=eat&item=${uuid(30)}`],
  ["mp-daysheet", "/meals?view=day&sheet=day"],
  ["mp-other", "/meals?view=day&sheet=other"],
  ["mp-fill", "/meals?view=week&sheet=fill"],
  ["mp-targets", "/meals?view=day&sheet=targets"],
  ["mp-templates", "/meals?view=week&sheet=templates"],
  ["mp-keys", "/meals?view=day&sheet=keys"],
  ["pantry", "/pantry"],
  ["pantry-food", `/pantry/${ids.pasta}`],
  ["pantry-count", `/pantry?sheet=count&food=${ids.pasta}`],
  ["pantry-used", `/pantry/${ids.pasta}?sheet=used`],
  ["shopping", "/shopping"],
  ["shop-row", `/shopping?sheet=row&food=${ids.pasta}`],
  ["shop-add", "/shopping?sheet=add"],
  ["shop-store", "/shopping/store"],
];

/** Page title edge by project and screen, to compare sister screens at the end. */
const insets = new Map<string, number>();
const problems: string[] = [];
// Every test starts clean: a worker that runs two tests of the file would otherwise carry the first one's problems into the second.
test.beforeEach(() => {
  problems.length = 0;
  insets.clear();
});

async function look(page: Page, mode: string, name: string): Promise<void> {
  await page.waitForTimeout(350);
  const project = test.info().project.name;
  const tag = `${project} ${mode}/${name}`;
  if (!(await noSidewaysScroll(page))) problems.push(`${tag}: scrolls sideways`);
  for (const v of await axeViolations(page)) problems.push(`${tag}: axe ${v}`);
  for (const s of await smallTargets(page)) problems.push(`${tag}: small target ${s}`);
  for (const s of await tallRowTitles(page)) problems.push(`${tag}: row title ${s}`);
  const edges = await leftEdges(page);
  for (const s of await layoutProblems(page)) problems.push(`${tag}: ${s}`);
  if (edges.h1 >= 0 && !name.includes("store")) insets.set(tag, edges.h1);
  if (DIR !== undefined) {
    await page.screenshot({ path: `${DIR}/${mode}-${project}-${name}.png` });
    await page.screenshot({ path: `${DIR}/${mode}-${project}-${name}-full.png`, fullPage: true });
  }
}

async function visit(page: Page, mode: string): Promise<void> {
  for (const [name, path] of SCREENS) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).or(page.getByRole("dialog")).first()).toBeVisible();
    await look(page, mode, name);
  }
}

function report(): void {
  // Sister screens (not sheets, not the full-screen store mode) share the page's left edge.
  const pages = Array.from(insets.entries()).filter(([tag]) => !/mp-(add|item|eat|daysheet|other|fill|targets|templates|keys)|pantry-(count|used)|shop-(row|add)|food-photo/.test(tag));
  const byProject = new Map<string, Set<number>>();
  for (const [tag, x] of pages) byProject.set(tag.split(" ")[0] ?? "", (byProject.get(tag.split(" ")[0] ?? "") ?? new Set<number>()).add(x));
  for (const [project, xs] of byProject) if (xs.size > 1) problems.push(`${project}: the page title starts at different edges on sister screens: ${Array.from(xs).join(", ")} px`);
  if (problems.length > 0) console.log(`AUDIT PROBLEMS (${String(problems.length)})\n${problems.join("\n")}`);
  expect(problems).toEqual([]);
}

test("area audit on rich data", async ({ page }) => {
  test.setTimeout(480_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  // 37 g more pasta in the cupboard than the plan reserves: two different facts must not look like one repeated figure.
  const more = record("stock_movements", uuid(0x90), { id: uuid(0x90), foodId: ids.pasta, day: dayAt(-1), kind: "correction-add", quantity: { amount: 37, unit: "g" } });
  await importBackup(page, todayBackup({ extra: [more] }));
  await visit(page, "rich");
  expect(WEEK).toMatch(/^\d{4}-/);
  report();
});

test("every button and link is a 44 px target by itself, rows that stretch one included", async ({ page }) => {
  await importBackup(page, todayBackup());
  for (const path of ["/", "/shopping/store", "/shopping", "/pantry"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    // A link in a list title stretches over its row (the row is the target); a button must be 44 px tall itself.
    const small = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>("main a[href], main button"))
        .filter((el) => !(el.tagName === "A" && getComputedStyle(el, "::after").position === "absolute"))
        .map((el) => ({ name: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30), h: el.getBoundingClientRect().height }))
        .filter((x) => x.h > 0 && x.h < 43.5),
    );
    expect(small, path).toEqual([]);
  }
});

test("area audit on empty data", async ({ page }) => {
  test.setTimeout(480_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await visit(page, "empty");
  report();
});

const part = (page: Page, name: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name, exact: true }) }).last();

test("Today without a weight: the field label, the invitation and the one button share the card's left edge and the field is a real target (SNW-6800, SNW-7100)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const label = page.getByText("Oggi (kg)").first();
  await expect(label).toBeVisible();
  const invitation = page.getByText(/Scrivi la prima pesata/);
  const save = part(page, "Peso").getByRole("button", { name: "Salva", exact: true });
  const field = part(page, "Peso").getByLabel("Oggi (kg)");
  const [a, b, c, d] = await Promise.all([label.boundingBox(), invitation.boundingBox(), save.boundingBox(), field.boundingBox()]);
  expect(Math.abs((a?.x ?? -1) - (b?.x ?? -2))).toBeLessThanOrEqual(1);
  expect(Math.abs((a?.x ?? -1) - (c?.x ?? -3))).toBeLessThanOrEqual(1);
  expect(c?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(d?.height ?? 0).toBeGreaterThanOrEqual(44);
});
