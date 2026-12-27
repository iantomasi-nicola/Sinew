import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  «Salta» (Q1 a): a planned meal the person will not eat stays in the plan, struck through and said in words, and leaves the gap and the
  count of what is planned. Done with a swipe towards the end, the X key on the entry, or the sheet of the entry; always with «Annulla».
  Synthetic week of support/kitchen-backup.ts (day 0 is today: eggs at breakfast, the pasta recipe at lunch).
*/

const planned = (page: Page) => page.getByText(/^Pianificato [\d.]+ kcal/);

test.describe("touch", () => {
  test.use({ hasTouch: true });
  test("swipe towards the end skips the entry (word «Salta» behind the row), the row says «Saltato», and Annulla puts it back", async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "the swipe is a touch gesture of the phone layout");
    const errors = watchErrors(page);
    await importBackup(page, kitchenBackup());
    await page.goto("/meals?view=day");
    const eggs = page.getByRole("link", { name: "Uova di prova", exact: true });
    await expect(eggs).toBeVisible();
    const before = await planned(page).textContent();
    const row = page.locator("li", { has: eggs });
    await row.evaluate((e) => e.scrollIntoView({ block: "center" }));
    const box = (await row.boundingBox())!;
    const y = box.y + box.height / 2;
    const start = box.x + box.width * 0.3;
    const cdp = await page.context().newCDPSession(page);
    const touch = async (type: "touchStart" | "touchMove" | "touchEnd", x: number): Promise<void> => {
      await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    };

    // The wrong way (towards the start) is «Togli», the other way is «Salta»: held half way it shows the word, armed past the threshold.
    await touch("touchStart", start);
    for (const dx of [20, 60, 110, 150]) await touch("touchMove", start + dx);
    await expect(row.getByText("Salta", { exact: true })).toBeVisible();
    await expect(row.getByText("Togli", { exact: true })).toBeHidden();
    await expect(row).toHaveAttribute("data-armed", "");
    await shot(page, "plan-skip-swipe");
    await touch("touchEnd", 0);

    await expect(page.getByText("Saltato: Uova di prova. Non conta nel piano.")).toBeVisible();
    await expect(row.getByText("Saltato", { exact: false })).toBeVisible();
    await expect(page).not.toHaveURL(/sheet=item/);
    // The plan line no longer counts it.
    await expect(planned(page)).not.toHaveText(before ?? "");
    expect(await noSidewaysScroll(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    expect(await smallTargets(page)).toEqual([]);
    await shot(page, "plan-skip-done");

    await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
    await expect(planned(page)).toHaveText(before ?? "");
    await expect(row.getByText("Saltato", { exact: false })).toHaveCount(0);

    // A short swipe changes nothing.
    await touch("touchStart", start);
    for (const dx of [10, 20, 30, 40]) await touch("touchMove", start + dx);
    await touch("touchEnd", 0);
    await expect(row.getByText("Saltato", { exact: false })).toHaveCount(0);
    expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
  });
});

test("X skips the focused entry and puts it back; the row offers «Rimetti in programma»; the sheet of the entry does the same; reload keeps it", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day");
  const eggs = page.getByRole("link", { name: "Uova di prova", exact: true });
  await expect(eggs).toBeVisible();
  const before = await planned(page).textContent();

  await eggs.focus();
  await page.keyboard.press("x");
  await expect(page.getByText("Saltato: Uova di prova. Non conta nel piano.")).toBeVisible();
  const row = page.locator("li", { has: eggs });
  await expect(row).toContainText("Saltato");
  await expect(planned(page)).not.toHaveText(before ?? "");
  // A skipped meal is not eaten and not a gap: the row offers to put it back, not to tick it.
  await expect(row.getByRole("button", { name: "Segna mangiato", exact: true })).toHaveCount(0);
  await page.reload();
  await expect(row).toContainText("Saltato");

  await page.getByRole("button", { name: "Rimetti in programma: Uova di prova" }).click();
  await expect(page.getByText("Rimesso in programma: Uova di prova.")).toBeVisible();
  await expect(planned(page)).toHaveText(before ?? "");
  await expect(row).not.toContainText("Saltato");

  // The sheet of the entry: «Altre azioni» › «Salta», and from there «Rimetti in programma».
  await eggs.click();
  await page.getByText("Altre azioni", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Salta", exact: true }).click();
  await expect(page.getByText("Saltato: Uova di prova. Non conta nel piano.")).toBeVisible();
  await expect(row).toContainText("Saltato");
  await shot(page, "plan-skip-day");
  expect(await axeViolations(page)).toEqual([]);

  // An entry already eaten is a fact: it cannot be skipped.
  await page.getByRole("button", { name: "Rimetti in programma: Uova di prova" }).click();
  await row.getByRole("button", { name: "Segna mangiato", exact: true }).click();
  await expect(row.getByRole("button", { pressed: true })).toBeVisible();
  await eggs.focus();
  await page.keyboard.press("x");
  await expect(page.getByText(/già mangiato: toglilo dai mangiati per saltarlo/)).toBeVisible();
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});
