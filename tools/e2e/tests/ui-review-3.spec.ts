import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { dayAt, kitchenBackup, record } from "./support/kitchen-backup";
import { unevenRows } from "./support/layout-checks";
import { importBackup } from "./support/page-checks";
import { todayBackup } from "./support/today-backup";
import { trainingBackup } from "./support/training-backup";

/*
  Measures that keep the defects of the third UI review from coming back (SNW-3700..3708): the Save of the check-in fills the width of its form,
  the erase action sits in an action bar, the invitation to set limits is made once (on the plan), the rows of a list are as tall as each other,
  no tab is lit for a screen that is not one of the tabs, the soreness reminder comes before the choice it is about, colours read in every palette.
  Pictures only when E2E_SHOTS names a folder.
*/
const DIR = process.env["E2E_SHOTS"];
const PALETTES = ["forest", "minimal", "vivid"] as const;
const sore = "00000000-0000-4000-8000-00000000cc01";

async function seed(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, todayBackup());
  await importBackup(page, trainingBackup({ withIntervals: true }));
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true, extra: [record("soreness_days", sore, { id: sore, day: dayAt(0), groups: { quadriceps: 1, calves: 1 } })] }));
}

test("shots for the third UI review (E2E_SHOTS only)", async ({ page }, info) => {
  test.skip(DIR === undefined, "pictures only");
  test.setTimeout(500_000);
  await seed(page);
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const [name, path] of [
      ["checkin", "/checkin"],
      ["settings", "/settings"],
      ["today", "/"],
      ["plan", "/meals"],
      ["log", "/training/log"],
      ["more", "/more"],
      ["workout", "/workout"],
      ["evidence", "/meals/supplements"],
      ["spending", "/meals/spending"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await page.screenshot({ path: `${DIR}/r3-${info.project.name}-${palette}-${name}.png`, fullPage: true });
    }
    await page.goto("/settings");
    await page.getByText("Dati", { exact: true }).click();
    await page.getByText("Cancella tutto da questo dispositivo", { exact: true }).click();
    await page.screenshot({ path: `${DIR}/r3-${info.project.name}-${palette}-settings-data.png`, fullPage: true });
  }
});

test("check-in: Save fills the width of its form at every width, like on the phone (SNW-3700)", async ({ page }) => {
  await page.goto("/checkin");
  const save = page.getByRole("button", { name: "Salva", exact: true });
  await expect(save).toBeVisible();
  const box = (await save.boundingBox())!;
  const field = (await page.getByLabel("Peso (kg)").first().boundingBox())!;
  const form = await save.evaluate((el) => el.closest("form, fieldset, section, div[class*=form i]")?.getBoundingClientRect().width ?? 0);
  expect(box.height, "Save is the 44 px token").toBeGreaterThanOrEqual(43.5);
  expect(box.x, "Save starts where the fields start").toBeLessThanOrEqual(field.x + 1);
  expect(box.width, "Save is as wide as the column it closes").toBeGreaterThanOrEqual(Math.min(form, 320) - 2);
});

test("settings › data: «Erase everything» is a word-sized destructive action at the start, like the other destructive actions, not a stretched and centred button (SNW-3701)", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/settings");
  await page.getByText("Dati", { exact: true }).click();
  await page.getByText("Cancella tutto da questo dispositivo", { exact: true }).click();
  const button = page.getByRole("button", { name: "Cancella tutto…" });
  await expect(button).toBeVisible();
  const lead = page.getByText("Toglie da qui record, foto").first();
  const geometry = await button.evaluate((el, leadText) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const word = range.getBoundingClientRect();
    const lead = Array.from(document.querySelectorAll("p")).find((p) => (p.textContent ?? "").startsWith(leadText))!.getBoundingClientRect();
    return { wordLeft: word.left, leadLeft: lead.left, buttonWidth: el.getBoundingClientRect().width, leadWidth: lead.width };
  }, "Toglie da qui record");
  await expect(lead).toBeVisible();
  expect(Math.abs(geometry.wordLeft - geometry.leadLeft), "its word starts on the edge of the text above").toBeLessThanOrEqual(1.5);
  expect(geometry.buttonWidth, "a word-sized button, not stretched").toBeLessThan(geometry.leadWidth / 2);
});

test("the invitation to set the limits is made once: on the plan, not on Today (SNW-3302)", async ({ page }) => {
  await seed(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Alimentazione", exact: true, level: 2 })).toBeVisible();
  await expect(page.getByRole("link", { name: /Imposta i limiti/ })).toHaveCount(0);
  await page.goto("/meals");
  await expect(page.getByRole("link", { name: "Imposta i limiti" })).toHaveCount(1);
});

test("the lists of the log are made of rows as tall as each other, with or without a note under the figure (SNW-3425)", async ({ page }) => {
  await seed(page);
  await page.goto("/training/log");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  const heights = await page.evaluate(() => Array.from(document.querySelectorAll("main ul > li")).filter((li) => li.querySelector('[class*="_figure_"]') !== null || li.querySelector('[class*="_note_"]') !== null).map((li) => ({ text: (li.textContent ?? "").slice(0, 20), height: Math.round(li.getBoundingClientRect().height * 10) / 10, note: li.querySelector('[class*="_note_"]') !== null })));
  const withNote = heights.filter((h) => h.note).map((h) => h.height);
  const without = heights.filter((h) => !h.note).map((h) => h.height);
  expect(withNote.length).toBeGreaterThan(0);
  expect(without.length).toBeGreaterThan(0);
  expect(new Set([...withNote, ...without]).size, `row heights ${JSON.stringify(heights)}`).toBe(1);
  expect(await unevenRows(page)).toEqual([]);
});

test("a nutrition screen opened from More lights no tab; the plan lights «Piano» (SNW-3703)", async ({ page }) => {
  await page.goto("/meals/spending");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  // The tabs (phone, tablet) or the sidebar pages (desktop): whichever shows «Piano» must not mark it as the current page.
  const piano = page.getByRole("link", { name: "Piano", exact: true });
  await expect(piano.first()).toBeVisible();
  expect(await piano.evaluateAll((links) => links.filter((l) => l.getAttribute("aria-current") === "page").length), "«Piano» is not current").toBe(0);
  await page.goto("/meals");
  await expect(piano.first()).toBeVisible();
  expect(await piano.evaluateAll((links) => links.filter((l) => l.getAttribute("aria-current") === "page").length), "«Piano» is current on the plan").toBeGreaterThan(0);
});

test("the soreness reminder comes before the choice of workout, above the script field (SNW-3704)", async ({ page }) => {
  await seed(page);
  await page.goto("/workout");
  await page.getByRole("radio", { name: "Script", exact: true }).check();
  const note = (await page.getByText(/Dolori segnati oggi/).boundingBox())!;
  const script = (await page.getByLabel("Script dell'allenamento").boundingBox())!;
  const start = (await page.getByRole("button", { name: "Avvia", exact: true }).boundingBox())!;
  expect(note.y + note.height, "the note ends before the script field starts").toBeLessThanOrEqual(script.y);
  expect(note.y).toBeLessThan(start.y);
});

test("text on the accent fills reads at 4.5:1 in every palette, vivid included (SNW-3708)", async ({ page }) => {
  test.setTimeout(240_000);
  await seed(page);
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const path of ["/", "/meals", "/checkin", "/training/log", "/workout", "/settings", "/style"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      expect((await axeViolations(page)).filter((v) => v.startsWith("color-contrast")), `${palette} ${path}`).toEqual([]);
    }
  }
});
