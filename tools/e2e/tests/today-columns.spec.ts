import type { Json } from "@sinew/data";
import { expect, test, type Page } from "./support/test";
import { dayAt, ids, kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup } from "./support/page-checks";
import { todayBackup } from "./support/today-backup";

/*
  Today on a desktop (1440): the column of the meals and the column of the rest end at about the same height. The meals column used
  to stop 160 px above the other and leave a void under «Prossimo pasto»; now it lists the meals still to come (SNW-7003).
  The test names no weekday: every plan item is placed on today with dayAt(0).

    E2E_PORT=5901 pnpm --filter @sinew/e2e test today-columns --trace off
*/
/** The most one column may end above the other (px): under a card of the other column (about 150 px tall) and well under the 260 px of a hole. */
const MAX_END_GAP = 120;
const DIR = process.env["E2E_SHOTS"];

const uuid = (n: number): string => `00000000-0000-4000-8000-${(0xb000 + n).toString(16).padStart(12, "0")}`;
const plan = (n: number, slot: string, ref: Json) => record("plan_items", uuid(n), { id: uuid(n), day: dayAt(0), slot, ref });

/** A full day of meals (four slots) on top of the week of the shared fixture, with a workout and two weigh-ins (so «Questa settimana» has its sentence). */
function fullDay(): Buffer {
  return todayBackup({
    extra: [
      plan(1, "snack", { kind: "food", foodId: ids.milk, quantity: { amount: 200, unit: "ml" } }),
      plan(2, "dinner", { kind: "food", foodId: ids.pasta, quantity: { amount: 80, unit: "g" } }),
    ],
  });
}

/** How far the shorter of the two columns of the page ends above the taller one. */
async function endGap(page: Page): Promise<number> {
  return page.evaluate(() => {
    const split = document.querySelector<HTMLElement>('main [class*="_split_"]');
    if (split === null) return -1;
    const ends = Array.from(split.children)
      .filter((c) => c.getBoundingClientRect().height > 0)
      .map((c) => c.getBoundingClientRect().bottom);
    return ends.length < 2 ? 0 : Math.max(...ends) - Math.min(...ends);
  });
}

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "the two columns exist from 1100 px");
});

for (const [name, backup] of [["two meals", () => kitchenBackup()], ["four meals", fullDay]] as const) {
  test(`${name} today: the meals column ends where the other does`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await importBackup(page, backup());
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Prossimo pasto" })).toBeVisible();
    await page.waitForTimeout(400);
    if (DIR !== undefined) await page.screenshot({ path: `${DIR}/today-${name.replace(" ", "-")}.png`, fullPage: true });
    expect(await endGap(page)).toBeLessThanOrEqual(MAX_END_GAP);
  });
}

test("the meals still to come are listed once, after the next one", async ({ page }) => {
  await importBackup(page, fullDay());
  await page.goto("/");
  const later = page.getByRole("region", { name: "Più tardi oggi" });
  await expect(later).toBeVisible();
  // Lunch, snack and dinner are still to come; breakfast is the next meal and is not repeated.
  await expect(later.getByRole("listitem")).toHaveCount(3);
  await expect(later.getByText("Colazione")).toHaveCount(0);
});

test("empty data: the list of later meals is not there", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.getByText("Più tardi oggi")).toHaveCount(0);
});
