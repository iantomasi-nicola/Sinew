import { expect, test } from "@playwright/test";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup } from "./support/page-checks";
import { todayBackup } from "./support/today-backup";
import { trainingBackup } from "./support/training-backup";

/*
  Measures that keep the defects of the second UI review from coming back (SNW-3418..3422):
  a collapsible inside a card is part of the card (no second surface, same left edge), the check-in legend does not share a line with the
  sentence, the pantry hint is not squeezed into a sliver next to the sort menu, a number is never a sentence, the build date never breaks.
*/
test("ui review 2: shared layout defects stay fixed", async ({ page }) => {
  test.setTimeout(180_000);
  await importBackup(page, todayBackup());
  await importBackup(page, trainingBackup({ withIntervals: true }));
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));

  // A collapsible inside a card draws no surface of its own and its title starts where the card's content starts.
  for (const url of ["/progress", "/workout"]) {
    await page.goto(url);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    const nested = await page.evaluate(() => {
      const out: string[] = [];
      for (const d of Array.from(document.querySelectorAll("details"))) {
        const card = d.parentElement?.closest("section, article, div[class*=card i]");
        const heading = card?.querySelector("h2");
        if (card === null || card === undefined || heading === null || heading === undefined || !card.contains(d)) continue;
        const own = getComputedStyle(d).backgroundColor;
        const summary = d.querySelector("summary")!;
        const padding = parseFloat(getComputedStyle(summary).paddingLeft);
        if (own !== "rgba(0, 0, 0, 0)" || padding > 0) out.push(`${d.textContent?.slice(0, 30)} bg=${own} padding=${padding}`);
      }
      return out;
    });
    expect(nested, `${url} nested disclosure`).toEqual([]);
  }

  // Check-in history: the legend badge and its sentence are on two lines.
  await page.goto("/checkin");
  const legend = page.locator("p", { hasText: "Tocca una pesata per correggerla" });
  await expect(legend).toBeVisible();
  const [badge, sentence] = await legend.evaluate((p) => {
    const kids = Array.from(p.children).map((c) => c.getBoundingClientRect());
    return [kids[0]!.bottom, kids[1]!.top];
  });
  expect(sentence, "legend sentence starts below the badge").toBeGreaterThanOrEqual(badge! - 1);

  // Pantry: the hint beside the sort menu keeps a readable width.
  await page.goto("/pantry");
  const hint = page.getByText("Con una parola vedi anche");
  await expect(hint).toBeVisible();
  expect((await hint.boundingBox())!.width, "pantry hint width").toBeGreaterThanOrEqual(test.info().project.name === "phone" ? 230 : 230);

  // A «not enough data» sentence is a note, not the value of a tile.
  await page.goto("/progress");
  const tile = page.locator("div", { has: page.locator("dt", { hasText: "Sulla settimana prima" }) }).locator("dd").first();
  if ((await tile.count()) > 0) expect((await tile.innerText()).split("\n")[0]!.length, "value is short").toBeLessThanOrEqual(12);

  // The build date keeps its hyphens together.
  await page.goto("/settings");
  const version = page.getByText(/^Versione .* build/);
  await expect(version).toBeVisible();
  expect(await version.innerText()).not.toMatch(/\d{4}-\d{2}-\d{2}/);
});
