import { expect, test, type Page } from "../tests/support/test";
import type { Json } from "@sinew/data";
import { nowMs } from "../tests/support/clock";
import { backupWith } from "../tests/support/backup-file";
import { dayAt } from "../tests/support/kitchen-backup";
import { noSidewaysScroll, watchErrors } from "../tests/support/page-checks";

/*
  Two years of use (SNW-2103): 200 foods, 100 recipes, 5000 meals, 700 weigh-ins, 800 activities, 1500 stock movements,
  all synthetic. It measures what a person feels (restore, opening, switching screen, searching, scrolling) and fails
  only past a LIMIT chosen at about 5x the time seen on a development laptop: a shared CI runner is slow and noisy, so a
  limit catches a real regression (an O(n^2) loop over the history) without flaking. The times are printed on every run.
  Declared limits (ms; a screen may also pass at 5x its empty-data time + 1.5 s, because a busy runner slows both): restore 60 000 · cold open of Oggi 8 000 · each main screen 6 000 · food search 2 500 · scroll frame gap 400.
*/

const LIMITS = { restore: 60_000, open: 8_000, screen: 6_000, search: 2_500, scrollGap: 400 } as const;

const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
let sequence = 0;
const rec = (collection: string, id: string, data: Json): Json => {
  sequence += 1;
  return { collection, id, data, hlc: `${String(nowMs() - 3_600_000 + sequence).padStart(15, "0")}:000000:e2e`, deleted: false };
};

const FOODS = 200;
const RECIPES = 100;
const SLOTS = ["breakfast", "lunch", "dinner", "snack"] as const;

/** The two-year world as plain JSON (no domain code, so nothing here shares a bug with the app). */
function twoYears(): Buffer {
  sequence = 0;
  const out: Json[] = [];
  const food = (i: number): string => uuid(1 + i);
  for (let i = 0; i < FOODS; i++) {
    out.push(rec("foods", food(i), { id: food(i), name: `Alimento sintetico ${String(i).padStart(3, "0")}`, brand: null, basis: "g", per100: { kcal: 80 + (i % 40) * 5, protein: 5 + (i % 7), carbs: 10 + (i % 11), fat: 2 + (i % 5) }, barcode: null, source: "user", confirmed: true, aisle: "pantry", aisleBy: "user", packSize: { amount: 500, unit: "g" } }));
  }
  for (let i = 0; i < RECIPES; i++) {
    const id = uuid(1000 + i);
    out.push(rec("recipes", id, { id, name: `Ricetta sintetica ${String(i).padStart(3, "0")}`, servings: 2, ingredients: [0, 1, 2].map((k) => ({ foodId: food((i * 3 + k) % FOODS), quantity: { amount: 100 + k * 20, unit: "g" } })) }));
  }
  for (let i = 0; i < 5000; i++) {
    const id = uuid(10_000 + i);
    // 730 days back from today, about seven meals a day spread over four slots.
    out.push(rec("meal_log", id, { id, day: dayAt(-(i % 730)), slot: SLOTS[i % 4] ?? "snack", ref: { kind: "food", foodId: food(i % FOODS), quantity: { amount: 50 + (i % 10) * 10, unit: "g" } } }));
  }
  for (let i = 0; i < 700; i++) {
    const id = uuid(20_000 + i);
    out.push(rec("weigh_ins", id, { id, day: dayAt(-i), weightKg: 80 - (i % 30) / 10, source: "manual" }));
  }
  for (let i = 0; i < 800; i++) {
    const id = uuid(30_000 + i);
    out.push(rec("activities", id, { id, source: "manual", sport: "run", day: dayAt(-i), startMinute: 425, durationSeconds: 3000 + (i % 20) * 60, distanceMeters: 8000 + (i % 15) * 100 }));
  }
  for (let i = 0; i < 1500; i++) {
    const id = uuid(40_000 + i);
    out.push(rec("stock_movements", id, { id, foodId: food(i % FOODS), day: dayAt(-(i % 700)), kind: i % 3 === 0 ? "purchase" : "correction-add", quantity: { amount: 200 + (i % 5) * 100, unit: "g" } }));
  }
  return backupWith([], out);
}

/** Settings › Restore as a person does it, with room for a big file (the shared helper waits 5 s, enough for a week of data). */
async function restoreBig(page: Page, file: Buffer): Promise<void> {
  await page.goto("/settings/restore");
  await page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: file });
  await expect(page.getByText("Record nel file")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fatto" })).toBeVisible({ timeout: LIMITS.restore });
}

test.describe("two years of data", () => {
  test("restore, open, switch screen, search and scroll stay within the declared limits", async ({ page }, info) => {
    test.skip(!["chromium-phone-390", "chromium-desktop-1440"].includes(info.project.name), "timings: Chromium phone and desktop are enough");
    test.setTimeout(240_000);
    const errors = watchErrors(page);
    const times: Record<string, number> = {};
    const timed = async (label: string, work: () => Promise<void>): Promise<void> => {
      const start = performance.now();
      await work();
      times[label] = performance.now() - start;
    };
    const file = twoYears();
    const SCREENS = [["meals", "/meals"], ["shopping", "/shopping"], ["pantry", "/pantry"], ["progress", "/progress"], ["foods", "/foods"]] as const;
    const openScreen = async (path: string): Promise<void> => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 3 * LIMITS.screen });
      await expect(page.getByRole("main")).not.toContainText("Caricamento");
    };
    // The same screens with no data: on a loaded machine both numbers grow together, so the verdict compares the two.
    const empty: Record<string, number> = {};
    for (const [name, path] of SCREENS) {
      await timed(`empty-${name}`, () => openScreen(path));
      empty[name] = times[`empty-${name}`]!;
    }
    await timed("restore", () => restoreBig(page, file));
    expect(times["restore"]!).toBeLessThan(LIMITS.restore);

    await timed("open", async () => {
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1, name: "Oggi" })).toBeVisible({ timeout: 3 * LIMITS.open });
      await expect(page.getByRole("main")).not.toContainText("Caricamento");
    });
    expect(times["open"]!).toBeLessThan(LIMITS.open);

    for (const [name, path] of SCREENS) {
      await timed(name, () => openScreen(path));
      // Within the declared limit, or within 5x of the same screen empty plus 1.5 s (a busy runner slows both).
      expect(times[name]!, `${name} opening`).toBeLessThan(Math.max(LIMITS.screen, 5 * empty[name]! + 1500));
      expect(await noSidewaysScroll(page)).toBe(true);
    }

    await page.goto("/foods");
    const search = page.getByRole("searchbox").first();
    await expect(search).toBeVisible();
    await timed("search", async () => {
      await search.fill("sintetico 17");
      await expect(page.getByRole("main").getByText("Alimento sintetico 171").first()).toBeVisible();
    });
    expect(times["search"]!).toBeLessThan(LIMITS.search);

    // Scroll the long list by wheel and measure the longest gap between two animation frames.
    await search.fill("");
    const gap = await page.evaluate(async () => {
      let worst = 0;
      let last = performance.now();
      let stop = false;
      const tick = (now: number): void => {
        worst = Math.max(worst, now - last);
        last = now;
        if (!stop) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      for (let i = 0; i < 20; i++) {
        window.scrollBy(0, 600);
        await new Promise((r) => setTimeout(r, 50));
      }
      stop = true;
      return worst;
    });
    times["scrollWorstFrameGap"] = Math.round(gap);
    expect(gap).toBeLessThan(LIMITS.scrollGap);

    console.log(`[large-data ${info.project.name}] ${JSON.stringify(times)}`);
    expect(errors).toEqual([]);
  });
});
