import { expect, test } from "./support/test";
import { kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup } from "./support/page-checks";

/*
  The native menu stays (it is the right one on every device), but its own arrow is drawn by the Select of @sinew/ui: the same
  distance from the edge as the text has on the other side (SNW-4703). The browser's own arrow sits 2 px from the edge, 12 px
  short of the text's side: the pair read as a mistake.
*/
const SCREENS = ["/training/new", "/foods/new", "/foods", "/progress/photos", "/training/records"];

test("every dropdown draws its arrow as far from the edge as its text is from the other one", async ({ page }) => {
  await importBackup(page, kitchenBackup({ extra: [record("foods", "f-1", { id: "f-1", name: "Riso di prova", basis: "per100g", per100: { kcal: 350 } })] }));
  const problems: string[] = [];
  let seen = 0;
  for (const path of SCREENS) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    // The heading is there before the data: wait for the placeholders to go, or a slower browser is read with no dropdown yet.
    await expect(page.locator('main [class*="_skeleton_"]')).toHaveCount(0);
    const found = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLSelectElement>("main select")).filter((s) => s.checkVisibility()).map((s) => {
        const box = s.getBoundingClientRect();
        const style = getComputedStyle(s);
        const caret = s.parentElement?.querySelector("svg")?.getBoundingClientRect() ?? null;
        return {
          name: s.getAttribute("aria-label") ?? s.id ?? "select",
          appearance: style.appearance,
          paddingStart: parseFloat(style.paddingLeft),
          gap: caret === null ? null : Math.round(box.right - caret.right),
        };
      }),
    );
    for (const s of found) {
      seen += 1;
      if (s.appearance !== "none") problems.push(`${path}: ${s.name} keeps the browser's own arrow`);
      else if (s.gap === null) problems.push(`${path}: ${s.name} has no arrow of its own`);
      else if (Math.abs(s.gap - s.paddingStart) > 1) problems.push(`${path}: ${s.name} arrow is ${String(s.gap)} px from the edge, the text ${String(s.paddingStart)} px`);
    }
  }
  expect(seen).toBeGreaterThanOrEqual(3);
  expect(problems).toEqual([]);
});
