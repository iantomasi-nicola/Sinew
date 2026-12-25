import { expect, test, type Page } from "./support/test";
import { dayAt, kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup } from "./support/page-checks";

/*
  Polish 4: the empty meals card of Today (SNW-5501), the wide Progress card (SNW-5301), chart labels (SNW-5302), the selected Chip
  (SNW-6000) and the update control in «More» (SNW-5900). Pictures when E2E_SHOTS names a folder; the measures always run.

    E2E_SHOTS=/path/to/folder E2E_PORT=5760 pnpm --filter @sinew/e2e test ux-polish-4 --trace off
*/
const DIR = process.env["E2E_SHOTS"];
const PALETTES = (process.env["E2E_PALETTES"] ?? "forest,minimal,vivid").split(",");
const uuid = (n: number): string => `00000000-0000-4000-8000-${(0xe500 + n).toString(16).padStart(12, "0")}`;

function richBackup(): Buffer {
  const weighIns = Array.from({ length: 30 }, (_, i) => record("weigh_ins", uuid(10 + i), { id: uuid(10 + i), day: dayAt(-i), weightKg: 72 + ((i * 7) % 5) / 10 + i * 0.05, source: "manual" }));
  return kitchenBackup({ extra: weighIns });
}

async function shot(page: Page, name: string): Promise<void> {
  if (DIR === undefined) return;
  await page.waitForTimeout(350);
  const project = test.info().project.name;
  await page.screenshot({ path: `${DIR}/${project}-${name}.png`, fullPage: true });
}

test("Today, empty: the meals card fills its room (no 60 px void under it)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await page.waitForTimeout(500);
  const gap = await page.evaluate(() => {
    const body = document.querySelector<HTMLElement>('[class*="mealsBody"]');
    const last = body?.lastElementChild;
    if (!body || !last) return -1;
    return body.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom;
  });
  await shot(page, "today-empty");
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(8);
});

test("Progress with data, three palettes", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, richBackup());
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await page.goto("/progress");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await shot(page, `progress-${palette}`);
  }
});

test("the selected Chip reads at 4.5:1 and carries a ring, in every palette", async ({ page }) => {
  for (const palette of PALETTES) {
    await page.goto("/");
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await page.goto("/style");
    const first = page.locator('button[aria-pressed="true"][class*="chip"]').first();
    // The style guide folds its sections: open the one with the choices.
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await page.getByText("Scelte", { exact: true }).click();
    await expect(first).toBeVisible();
    await shot(page, `chip-${palette}`);
    const r = await first.evaluate((el) => {
      const probe = (c: string): [number, number, number] => {
        const d = document.createElement("canvas").getContext("2d");
        if (!d) return [0, 0, 0];
        d.fillStyle = "#000";
        d.fillStyle = c;
        d.fillRect(0, 0, 1, 1);
        const px = d.getImageData(0, 0, 1, 1).data;
        return [px[0] ?? 0, px[1] ?? 0, px[2] ?? 0];
      };
      const lum = ([r, g, b]: [number, number, number]): number => {
        const f = (v: number): number => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const cs = getComputedStyle(el);
      const a = lum(probe(cs.color));
      const b = lum(probe(cs.backgroundColor));
      return { ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), shadow: cs.boxShadow };
    });
    expect(r.ratio, palette).toBeGreaterThanOrEqual(4.5);
    expect(r.shadow, palette).not.toBe("none");
  }
});

test("More keeps the update control at 320 px with text at 200%", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/more");
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  const button = page.getByRole("button", { name: /Controlla aggiornamenti/ });
  await expect(button).toBeVisible();
  await shot(page, "more-320-200");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("Progress: chart labels stay readable and the figures column has no void under it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, richBackup());
  await page.goto("/progress");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await page.waitForTimeout(400);
  const m = await page.evaluate(() => {
    const tick = document.querySelector<SVGTextElement>("svg text");
    const svg = tick?.ownerSVGElement;
    if (!tick || !svg) return null;
    const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    const px = parseFloat(getComputedStyle(tick).fontSize) * scale;
    const how = document.querySelector<HTMLElement>('[class*="weightHow"]');
    const figures = document.querySelector<HTMLElement>('[class*="weightFigures"]');
    return { px, howBelowFigures: how && figures ? how.getBoundingClientRect().top - figures.getBoundingClientRect().bottom : 0 };
  });
  expect(m).not.toBeNull();
  expect(m?.px).toBeGreaterThanOrEqual(9);
  expect(m?.px).toBeLessThanOrEqual(15);
  if (test.info().project.name === "desktop") expect(m?.howBelowFigures).toBeLessThan(40);
});
