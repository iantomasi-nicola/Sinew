import { expect, test } from "@playwright/test";

/*
  The row of page tabs (Cibo 4, Corpo 4, Allenati 5) shows every destination at once, on a phone and on a narrow one (360 px):
  it never scrolls sideways and no tab is cut by the edge of the screen (seen in the UI review: «Massimali» was cut at 390).
  On a desktop the pages are listed in the side menu instead.
*/
const SECTIONS = ["/meals", "/checkin", "/training"] as const;

for (const width of [390, 360]) {
  test(`tabs fit one row without scrolling at ${String(width)} px`, async ({ page }, info) => {
    test.skip(info.project.name === "desktop", "the side menu lists the pages on a desktop");
    await page.setViewportSize({ width, height: 800 });
    for (const path of SECTIONS) {
      await page.goto(path);
      const row = page.getByRole("main").getByRole("navigation", { name: "Pagine della sezione" });
      await expect(row).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForTimeout(300);
      const measure = await row.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return {
          overflow: el.scrollWidth - el.clientWidth,
          cut: Array.from(el.querySelectorAll("a")).filter((a) => a.getBoundingClientRect().right > box.right + 0.5 || a.getBoundingClientRect().left < box.left - 0.5).map((a) => a.textContent),
          small: Array.from(el.querySelectorAll("a")).filter((a) => a.getBoundingClientRect().height < 43.5).map((a) => a.textContent),
        };
      });
      expect(measure.overflow, `${path}: the row scrolls sideways`).toBeLessThanOrEqual(0);
      expect(measure.cut, `${path}: tabs cut by the edge`).toEqual([]);
      expect(measure.small, `${path}: tabs under 44 px`).toEqual([]);
    }
  });
}
