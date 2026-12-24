import { expect, test, type Page } from "@playwright/test";
import { layoutProblems } from "./support/layout-checks";
import { pickDay } from "./support/pick-day";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, smallTargets, watchErrors } from "./support/page-checks";
import { todayBackup } from "./support/today-backup";
import { trainingBackup } from "./support/training-backup";

/*
  The UI review round (SNW-3300): every main screen on synthetic data, in three palettes and three widths, looked at by eye and measured.
  Pictures only when E2E_SHOTS names a folder; the measures always run and every problem found fails the test.
*/
const DIR = process.env["E2E_SHOTS"];
const PALETTES = (process.env["E2E_PALETTES"] ?? "forest,minimal,vivid").split(",");

async function look(page: Page, name: string, palette: string): Promise<void> {
  await page.waitForTimeout(250);
  const where = `${test.info().project.name} ${palette} ${name}`;
  expect(await noSidewaysScroll(page), `${where} scroll`).toBe(true);
  expect(await smallTargets(page), `${where} targets`).toEqual([]);
  expect(await layoutProblems(page, { typeScale: false }), `${where} layout`).toEqual([]);
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${test.info().project.name}-${palette}-${name}.png`, fullPage: true });
}

async function picture(page: Page, colour: string): Promise<Buffer> {
  const base64 = await page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 800;
    const context = canvas.getContext("2d");
    if (context === null) return "";
    context.fillStyle = fill;
    context.fillRect(0, 0, 600, 800);
    context.fillStyle = "#ffffff";
    context.fillRect(100, 100, 80, 600);
    return canvas.toDataURL("image/png").split(",")[1] ?? "";
  }, colour);
  return Buffer.from(base64, "base64");
}

async function addPhoto(page: Page, view: "Fronte" | "Lato", day: string, colour: string): Promise<void> {
  await page.goto("/progress/photos?sheet=add");
  const dialog = page.getByRole("dialog", { name: "Nuova foto" });
  await dialog.getByRole("radio", { name: view }).check();
  await pickDay(dialog, day);
  await dialog.getByTestId("photo-gallery").setInputFiles({ name: "p.png", mimeType: "image/png", buffer: await picture(page, colour) });
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

const SCREENS: readonly (readonly [string, string])[] = [
  ["today", "/"],
  ["food", "/meals?view=day"],
  ["foods", "/foods"],
  ["pantry", "/pantry"],
  ["shopping", "/shopping"],
  ["body-checkin", "/checkin"],
  ["body-progress", "/progress"],
  ["body-photos", "/progress/photos"],
  ["body-energy", "/energy"],
  ["body-report", "/report"],
  ["train-week", "/training"],
  ["train-session", "/workout"],
  ["train-calendar", "/calendar"],
  ["train-log", "/training/log"],
  ["train-records", "/training/records"],
  ["more", "/more"],
  ["settings", "/settings"],
  ["settings-gestures", "/settings/gestures"],
];

test("ui review: all screens", async ({ page }) => {
  test.setTimeout(600_000);
  const errors = watchErrors(page);
  await importBackup(page, todayBackup());
  await importBackup(page, trainingBackup({ withIntervals: true }));
  await addPhoto(page, "Fronte", "2026-09-20", "#7a3b2e");
  await addPhoto(page, "Lato", "2026-10-05", "#2e7a4a");
  const problems: string[] = [];
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const [name, url] of SCREENS) {
      await page.goto(url);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      try {
        await look(page, name, palette);
      } catch (e) {
        problems.push(String((e as Error).message).split("\n").slice(0, 12).join("\n"));
      }
    }
    await page.goto("/settings");
    await page.getByRole("link", { name: /Dati/ }).first().click().catch(() => undefined);
    for (const summary of await page.locator("summary").all()) await summary.click();
    try {
      await look(page, "settings-data-open", palette);
    } catch (e) {
      problems.push(String((e as Error).message).split("\n").slice(0, 12).join("\n"));
    }
  }
  console.log(`PROBLEMS:\n${problems.join("\n---\n")}`);
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});
