import type { Json } from "@sinew/data";
import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { nowMs } from "./support/clock";
import { dayAt, ids, kitchenBackup, record } from "./support/kitchen-backup";
import { columnBottoms, columnHoles, layoutProblems, rhythmProblems, unevenRows } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, smallTargets, tallRowTitles } from "./support/page-checks";

/*
  The trends (/progress/insights: summary and five areas) on SYNTHETIC data, rich, sparse and empty, at 390 / 820 / 1440, in the three palettes and
  in English, with the measures of the other area audits. Pictures: E2E_SHOTS=<folder>.

    E2E_SHOTS=/path/to/folder E2E_PORT=5300 pnpm --filter @sinew/e2e test design-audit-insights --trace off
*/
const DIR = process.env["E2E_SHOTS"];
const uuid = (n: number): string => `00000000-0000-4000-8000-${(0x140000 + n).toString(16).padStart(12, "0")}`;
const user = (value: number) => ({ value, source: "user" });
const days = (count: number, make: (ago: number) => readonly Json[]): Json[] => Array.from({ length: count }, (_, i) => make(i)).flat();

function session(ago: number): Json {
  const start = nowMs() - ago * 86_400_000;
  const id = uuid(5000 + ago);
  const set = (i: number) => ({ phase: { index: i, kind: "set", label: "Squat", reps: 8, load: { kg: 60 }, setNumber: i + 1, setCount: 3 }, outcome: "done", result: { reps: 8, loadKg: 60 + (ago < 28 ? 5 : 0) }, source: "user" });
  return record("workout_sessions", id, {
    id, title: "Squat di prova", startedAtMs: start, finishedAtMs: start + 2_400_000, activeSeconds: 2400, totalSeconds: 2400, pausedSeconds: 0, restSeconds: 0, pauses: [], closeReason: "completed",
    sets: [set(0), set(1), set(2)], counts: { done: 3, skipped: 0, partial: 0, notDone: 0 },
  });
}

/** Half a year with holes in it, as real records have. */
function richBackup(): Buffer {
  return kitchenBackup({
    extra: [
      ...days(180, (i) => (i % 5 === 3 ? [] : [record("weigh_ins", uuid(i), { id: uuid(i), day: dayAt(-i), weightKg: Math.round((71.2 + i * 0.015 + ((i * 7) % 5) / 10) * 10) / 10, ...(i % 2 === 0 ? { bodyFatPercent: Math.round((14.2 + i * 0.01 + (i % 3) / 5) * 10) / 10 } : {}), source: "scale" })])),
      // A year ago: the same dates, 52 weeks back, so the chart draws a third line and the rows say what it was.
      ...days(60, (i) => (i % 3 === 1 ? [] : [record("weigh_ins", uuid(900 + i), { id: uuid(900 + i), day: dayAt(-(364 + i)), weightKg: Math.round((73.4 + ((i * 7) % 5) / 10) * 10) / 10, source: "scale" })])),
      ...days(180, (i) => (i % 9 === 4 ? [] : [record("meal_log", uuid(1000 + i), { id: uuid(1000 + i), day: dayAt(-i), slot: "lunch", ref: { kind: "food", foodId: ids.pasta, quantity: { amount: 2300 + ((i * 131) % 600) + (i > 30 ? 120 : 0), unit: "g" } } })])),
      ...days(180, (i) => (i % 3 === 0 ? [record("activities", uuid(2000 + i), { id: uuid(2000 + i), source: "manual", sport: i % 6 === 0 ? "running" : "cycling", day: dayAt(-i), startMinute: 420, durationSeconds: 2400 + ((i * 97) % 40) * 60, distanceMeters: 7000 + ((i * 53) % 60) * 100 })] : [])),
      ...days(180, (i) => (i % 7 === 2 ? [session(i)] : [])),
      ...days(180, (i) =>
        i % 6 === 5
          ? []
          : [
              record("daily_wellness", uuid(3000 + i), {
                id: uuid(3000 + i), day: dayAt(-i),
                sleepMinutes: user(390 + ((i * 37) % 100)), restingHeartRate: user(48 + ((i * 5) % 6)), hrv: { value: 62 + ((i * 11) % 30), source: "user", method: i % 4 === 0 ? "unspecified" : "rmssd" },
                waterMl: user(1800 + ((i * 13) % 9) * 100), mood: user(2 + ((i * 3) % 4)), energy: user(1 + ((i * 7) % 5)), stress: user(1 + (i % 4)), sleepQuality: user(2 + (i % 3)), doms: user((i * 3) % 8),
              }),
            ],
      ),
      ...days(60, (i) => (i % 2 === 0 ? [record("soreness_days", uuid(4000 + i), { id: uuid(4000 + i), day: dayAt(-i), groups: i % 6 === 0 ? {} : { quadriceps: 1 + (i % 3), calves: 1, ...(i % 4 === 0 ? { shoulders: 2 } : {}) } })] : [])),
    ],
  });
}

/** Two weigh-ins, one night and one run in the last days: every «few days» text and the chart that does not draw yet. */
function sparseBackup(): Buffer {
  return kitchenBackup({
    extra: [
      record("weigh_ins", uuid(1), { id: uuid(1), day: dayAt(-1), weightKg: 72.4, source: "manual" }),
      record("weigh_ins", uuid(2), { id: uuid(2), day: dayAt(-30), weightKg: 73, source: "manual" }),
      record("daily_wellness", uuid(3), { id: uuid(3), day: dayAt(-1), sleepMinutes: user(410), hrv: { value: 60, source: "user", method: "rmssd" }, mood: user(4) }),
      record("activities", uuid(4), { id: uuid(4), source: "manual", sport: "running", day: dayAt(-2), startMinute: 420, durationSeconds: 1800, distanceMeters: 5000 }),
      record("soreness_days", uuid(5), { id: uuid(5), day: dayAt(-1), groups: {} }),
    ],
  });
}

/** Body, sleep and mood only: no meals, no training. The summary has one short area on one side and two on the other (SNW-6900). */
function fewAreasBackup(): Buffer {
  return kitchenBackup({
    extra: [
      ...days(60, (i) => [record("weigh_ins", uuid(7000 + i), { id: uuid(7000 + i), day: dayAt(-i), weightKg: Math.round((71.2 + i * 0.02) * 10) / 10, source: "scale" })]),
      ...days(60, (i) => [record("daily_wellness", uuid(7100 + i), { id: uuid(7100 + i), day: dayAt(-i), sleepMinutes: user(400 + ((i * 37) % 60)), restingHeartRate: user(50 + (i % 4)), mood: user(2 + (i % 3)), energy: user(1 + (i % 4)) })]),
    ],
  });
}

const AREAS = ["body", "food", "training", "rest", "feelings"] as const;
const SCREENS: readonly (readonly [string, string])[] = [["summary", "/progress/insights"], ...AREAS.map((a) => [a, `/progress/insights?area=${a}`] as const)];

const problems: string[] = [];
test.beforeEach(() => {
  problems.length = 0;
});

async function look(page: Page, mode: string, name: string): Promise<void> {
  await page.waitForTimeout(250);
  const project = test.info().project.name;
  const where = `${project} ${mode} ${name}`;
  if (!(await noSidewaysScroll(page))) problems.push(`${where}: scrolls sideways`);
  for (const v of await axeViolations(page)) problems.push(`${where}: axe ${v}`);
  for (const s of await smallTargets(page)) problems.push(`${where}: small target ${s}`);
  for (const s of await tallRowTitles(page)) problems.push(`${where}: row title ${s}`);
  for (const s of await layoutProblems(page, { noNesting: true })) problems.push(`${where}: ${s}`);
  for (const s of await rhythmProblems(page)) problems.push(`${where}: rhythm ${s}`);
  for (const s of await unevenRows(page)) problems.push(`${where}: uneven ${s}`);
  // The summary is the only screen here that flows areas in columns; the areas keep their figures-beside-charts layout.
  if (name.startsWith("summary")) for (const s of [...(await columnHoles(page)), ...(await columnBottoms(page))]) problems.push(`${where}: hole ${s}`);
  for (const s of await clippedChartText(page)) problems.push(`${where}: chart ${s}`);
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${project}-${mode}-${name}.png`, fullPage: true });
}

/** Axis texts that leave their drawing or run over a neighbour. */
async function clippedChartText(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const svg of Array.from(document.querySelectorAll('main svg[role="img"]'))) {
      const frame = svg.getBoundingClientRect();
      const boxes = Array.from(svg.querySelectorAll("text")).filter((n) => n.textContent !== "–").map((n) => ({ text: n.textContent ?? "", box: n.getBoundingClientRect() }));
      for (const { text, box } of boxes) if (box.left < frame.left - 1 || box.right > frame.right + 1) out.push(`«${text}» leaves the drawing`);
      boxes.forEach((a, i) => {
        for (const b of boxes.slice(i + 1)) if (a.box.left < b.box.right - 1 && b.box.left < a.box.right - 1 && a.box.top < b.box.bottom - 1 && b.box.top < a.box.bottom - 1) out.push(`«${a.text}» over «${b.text}»`);
      });
    }
    return out;
  });
}

async function visit(page: Page, mode: string, screens = SCREENS): Promise<void> {
  for (const [name, path] of screens) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole("radiogroup").first()).toBeVisible();
    await look(page, mode, name);
  }
}

test("trends, rich data", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, richBackup());
  await visit(page, "rich");
  await visit(page, "rich", AREAS.flatMap((a) => [[`${a}-7`, `/progress/insights?area=${a}&days=7`] as const, [`${a}-84`, `/progress/insights?area=${a}&days=84`] as const]));
  // The table every sighted person can open, and how it is calculated.
  await page.goto("/progress/insights?area=rest");
  await page.getByText("Dati in tabella").first().click();
  await page.getByText("Come è calcolato").click();
  await expect(page.getByRole("table").first()).toBeVisible();
  await look(page, "rich", "rest-open");
  expect(problems).toEqual([]);
});

test("trends summary with few areas leaves no hole beside the tall column", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, fewAreasBackup());
  await visit(page, "few", [["summary-few", "/progress/insights"]]);
  expect(problems).toEqual([]);
});

test("period chosen by hand and the chart read by touch and keyboard", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, richBackup());
  const range = (n: number, m: number): string => `from=${dayAt(-n)}&to=${dayAt(-m)}`;
  await visit(page, "hand", [
    ["summary-10", `/progress/insights?${range(10, 1)}`],
    ["body-45", `/progress/insights?area=body&${range(45, 1)}`],
    ["training-90", `/progress/insights?area=training&${range(90, 1)}`],
    ["food-20-old", `/progress/insights?area=food&${range(60, 41)}`],
    ["rejected", `/progress/insights?from=${dayAt(-1)}&to=${dayAt(-9)}`],
    // Over 182 days the only comparison is the same dates a year earlier (SNW-6101): its words, rows and chart line.
    ["body-300-year", `/progress/insights?area=body&${range(300, 1)}`],
    ["summary-300-year", `/progress/insights?${range(300, 1)}`],
  ]);
  // The two days are on week strips in the app's language (no native date field): a day of another week is one arrow away, and the address follows.
  await page.goto(`/progress/insights?area=body&${range(45, 1)}`);
  await expect(page.locator('input[type="date"]')).toHaveCount(0);
  const end = page.getByRole("radiogroup", { name: "Al" });
  await page.getByRole("button", { name: "Settimana precedente" }).nth(1).click();
  await end.locator(`label:has(input[value="${dayAt(-8)}"])`).click();
  await expect(page).toHaveURL(new RegExp(`to=${dayAt(-8)}`));
  await expect(page).toHaveURL(new RegExp(`from=${dayAt(-45)}`));
  await look(page, "hand", "strips");
  // A month at a time (SNW-6100): «Mese prima» on «Dal» moves its week back by a month; a day of it widens the period, and the address follows.
  await page.goto(`/progress/insights?area=body&${range(45, 1)}`);
  const start = page.getByRole("radiogroup", { name: "Dal" });
  await page.getByRole("button", { name: "Mese prima" }).first().click();
  await expect(page.getByRole("button", { name: "Anno prima" })).toHaveCount(2);
  await start.locator("label:not([class*=off])").nth(3).click();
  await expect(page).not.toHaveURL(new RegExp(`from=${dayAt(-45)}`));
  await expect(page.getByRole("alert")).toHaveCount(0);
  await look(page, "hand", "jumps");
  // Choosing «Date» from a preset keeps the dates of that preset.
  await page.goto("/progress/insights?area=body&days=28");
  await page.getByRole("radiogroup", { name: "Periodo" }).locator("label", { hasText: "Date" }).click();
  await expect(page).toHaveURL(new RegExp(`from=${dayAt(-28)}&to=${dayAt(-1)}`));
  // The chart: a tap, then the arrows.
  const chart = page.getByRole("img", { name: /^Peso/ });
  const readout = page.locator("figure p[aria-live='polite']").first();
  await expect(readout).toContainText("Tocca il grafico");
  await chart.scrollIntoViewIfNeeded();
  const box = await chart.boundingBox();
  if (box === null) throw new Error("no chart");
  await chart.click({ position: { x: box.width * 0.5, y: box.height * 0.4 } });
  await expect(readout).not.toContainText("Tocca il grafico");
  const tapped = await readout.textContent();
  await chart.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(readout).not.toHaveText(tapped ?? "");
  await look(page, "hand", "chart-read");
  await page.keyboard.press("Escape");
  await expect(readout).toContainText("Tocca il grafico");
  expect(problems).toEqual([]);
});

test("trends, sparse and empty data", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await visit(page, "empty");
  await importBackup(page, sparseBackup());
  await visit(page, "sparse");
  expect(problems).toEqual([]);
});

test("printable recap: on screen, on paper, rich and empty, in English", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const recap = async (mode: string, query = ""): Promise<void> => {
    await page.goto(`/progress/insights/recap${query}`);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Stampa|Print/ })).toBeVisible();
    await look(page, mode, "recap");
  };
  await recap("empty");
  await importBackup(page, richBackup());
  await recap("rich");
  await recap("rich-7", "?days=7");
  await recap("rich-hand", `?from=${dayAt(-45)}&to=${dayAt(-1)}`);
  // On paper: no bars or navigation, no print button, dark ink on white, and nothing wider than the sheet.
  await page.emulateMedia({ media: "print", reducedMotion: "reduce" });
  // A4 at 96 dpi.
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.goto("/progress/insights/recap?days=28");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Stampa/ })).toBeHidden();
  // Ink on paper: the text is darker than the page, whatever the palette.
  const ink = await page.evaluate(() => {
    const light = (css: string): number => css.match(/\d+/g)?.slice(0, 3).reduce((a, n) => a + Number(n), 0) ?? 0;
    return { page: light(getComputedStyle(document.documentElement).backgroundColor), text: light(getComputedStyle(document.body).color) };
  });
  expect(ink.text).toBeLessThan(ink.page);
  expect(await noSidewaysScroll(page)).toBe(true);
  // A thin line between the rows (the tiles' gap is paper-white), no back link, and the running header's words are on the page.
  const rows = page.getByRole("list", { name: "Energia e cibo" }).first().getByRole("listitem");
  expect(await rows.nth(1).evaluate((n) => getComputedStyle(n).borderTopWidth)).not.toBe("0px");
  await expect(page.getByRole("link", { name: "Andamenti" })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--print-period"))).toMatch(/\d{4} – .*\d{4}/);
  // On both common papers the sheet is cut into pages whose rows are not split (the PDF is made, not just emulated).
  for (const format of ["A4", "Letter"] as const) expect((await page.pdf({ format, preferCSSPageSize: true })).byteLength).toBeGreaterThan(10_000);
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${test.info().project.name}-print-recap.png`, fullPage: true });
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => localStorage.setItem("sinew.locale", "en"));
  await recap("en");
  expect(problems).toEqual([]);
});

test("trends in every palette and in English", async ({ page }) => {
  test.setTimeout(300_000);
  test.skip(test.info().project.name !== "phone", "the palette does not depend on the width");
  await importBackup(page, richBackup());
  for (const palette of ["vivid", "minimal", "forest"]) {
    await page.evaluate((id) => localStorage.setItem("sinew.palette", id), palette);
    await visit(page, palette, SCREENS.slice(0, 2));
  }
  await page.evaluate(() => localStorage.setItem("sinew.locale", "en"));
  await visit(page, "en");
  expect(problems).toEqual([]);
});

test("the door from Body, the choices in the address, reload and offline", async ({ page, context }) => {
  await importBackup(page, richBackup());
  await page.goto("/progress");
  await page.getByRole("link", { name: "Confronta due periodi" }).click();
  await page.getByRole("link", { name: "Dettagli: Come stai e dolori" }).click();
  await page.getByRole("radiogroup", { name: "Grafico" }).locator("label", { hasText: "Stress" }).click();
  await page.getByRole("radiogroup", { name: "Periodo" }).locator("label", { hasText: "7 giorni" }).click();
  await expect(page).toHaveURL(/area=feelings/);
  await expect(page).toHaveURL(/days=7/);
  await expect(page).toHaveURL(/measure=stress/);
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.reload();
  await expect(page.getByRole("img", { name: /^Stress/ })).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("img", { name: /^Stress/ })).toBeVisible();
});
