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
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${test.info().project.name}-${palette}-${name}.png`, fullPage: true });
  expect(await noSidewaysScroll(page), `${where} scroll`).toBe(true);
  expect(await smallTargets(page), `${where} targets`).toEqual([]);
  expect(await layoutProblems(page, { typeScale: false }), `${where} layout`).toEqual([]);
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
  ["recipes", "/recipes"],
  ["body-journal", "/progress/journal"],
  ["body-wellbeing", "/progress/wellbeing"],
  ["body-soreness", "/progress/soreness"],
  ["train-exercises", "/training/exercises"],
  ["nutrition-spending", "/meals/spending"],
  ["nutrition-prices", "/meals/prices"],
  ["nutrition-micros", "/meals/micros"],
  ["nutrition-fueling", "/meals/fueling"],
  ["nutrition-supplements", "/meals/supplements"],
  ["nutrition-reminders", "/meals/reminders"],
  ["nutrition-optimize", "/meals/optimize"],
  ["shopping-store", "/shopping/store"],
  ["energy-profile", "/energy/profile"],
  ["checkin-supplements", "/checkin/supplements"],
  ["intervals", "/intervals"],
  ["account", "/account"],
];

test("ui review: all screens", async ({ page }) => {
  test.setTimeout(600_000);
  const errors = watchErrors(page);
  await importBackup(page, todayBackup());
  await importBackup(page, trainingBackup({ withIntervals: true }));
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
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
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    try {
      await look(page, "settings-data-open", palette);
    } catch (e) {
      problems.push(String((e as Error).message).split("\n").slice(0, 12).join("\n"));
    }
  }
  console.log(`PROBLEMS:\n${problems.join("\n---\n")}`);
  expect(problems).toEqual([]);
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});

test.describe("touch", () => {
  test.use({ hasTouch: true });
  test("ui review: plan with swipe, storage full", async ({ page }, info) => {
    test.setTimeout(300_000);
    await importBackup(page, kitchenBackup());
    for (const palette of PALETTES) {
      await page.goto("/meals?view=day");
      await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
      await page.reload();
      await look(page, "plan-day", palette);
      await page.goto("/meals");
      await look(page, "plan-week", palette);
      if (info.project.name === "phone") {
        await page.goto("/meals?view=day");
        const eggs = page.getByRole("link", { name: "Uova di prova", exact: true });
        await expect(eggs).toBeVisible();
        const row = page.locator("li", { has: eggs });
        await row.evaluate((e) => e.scrollIntoView({ block: "center" }));
        const box = (await row.boundingBox())!;
        const y = box.y + box.height / 2;
        const start = box.x + box.width * 0.5;
        const cdp = await page.context().newCDPSession(page);
        const touch = async (type: "touchStart" | "touchMove" | "touchCancel", x: number): Promise<void> => {
          await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchCancel" ? [] : [{ x, y }] });
        };
        await touch("touchStart", start);
        for (const dx of [20, 60, 110, 150]) await touch("touchMove", start - dx);
        await look(page, "plan-swipe", palette);
        // The finger is past the commit threshold: letting go (touchEnd) would remove the egg from the plan, and that write races the next
        // navigation (the egg is then missing, or not, depending on timing). The gesture is cancelled instead, which leaves the plan intact.
        await touch("touchCancel", 0);
        await expect(row).not.toHaveAttribute("data-armed");
        await expect(eggs).toBeVisible();
      }
    }
    await page.goto("/checkin");
    await page.evaluate(() => {
      const w = window as unknown as { __quota: boolean };
      w.__quota = true;
      for (const name of ["put", "add"] as const) {
        const original = IDBObjectStore.prototype[name];
        IDBObjectStore.prototype[name] = function (this: IDBObjectStore, ...args: Parameters<typeof original>) {
          if (w.__quota) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
          return original.apply(this, args);
        } as typeof original;
      }
    });
    await page.getByLabel("Peso (kg)").fill("79,5");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await expect(page.locator("[role=alert]", { hasText: "NON è stata salvata" })).toBeVisible();
    await look(page, "space-full", PALETTES[0] ?? "forest");
  });
});
