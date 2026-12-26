import type { Json } from "@sinew/data";
import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { backupWith } from "./support/backup-file";
import { nowMs, weekdayIndex } from "./support/clock";
import { layoutProblems, rhythmProblems, unevenRows } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, smallTargets, tallRowTitles } from "./support/page-checks";

/*
  V1.2 Training, complete: custom exercises, endurance statistics, «Next time» on the pre-start page and in the plan, the story picture, and the
  tabs and titles of the Train area, on SYNTHETIC data at 390 / 820 / 1440 in the three palettes. Pictures: E2E_SHOTS=<folder>.

    E2E_SHOTS=/path/to/folder E2E_PORT=5270 pnpm --filter @sinew/e2e test training-v12 --trace off --workers=1
*/
const DIR = process.env["E2E_SHOTS"];
const DAY = 86_400_000;
const uuid = (n: number): string => `00000000-0000-4000-8000-${(0xa100 + n).toString(16).padStart(12, "0")}`;
let sequence = 0;
const record = (collection: string, id: string, data: Json): Json => {
  sequence += 1;
  return { collection, id, data, hlc: `${String(nowMs() - 120_000 + sequence).padStart(15, "0")}:000000:e2e`, deleted: false };
};
const isoDay = (daysAgo: number): string => new Date(nowMs() - daysAgo * DAY).toISOString().slice(0, 10);

function session(n: number, daysAgo: number, sets: readonly (readonly [string, number, number | null])[]): Json {
  const start = nowMs() - daysAgo * DAY;
  return record("workout_sessions", uuid(n), {
    id: uuid(n),
    title: "Forza di prova",
    startedAtMs: start,
    finishedAtMs: start + 1_800_000,
    activeSeconds: 1800,
    totalSeconds: 1800,
    pausedSeconds: 0,
    restSeconds: 0,
    pauses: [],
    closeReason: "completed",
    sets: sets.map(([label, reps, load], i) => ({ phase: { index: i, kind: "set", label, reps: 10, setNumber: i + 1, setCount: sets.length }, outcome: "done", result: { reps, ...(load === null ? {} : { loadKg: load }) }, source: "user" })),
    counts: { done: sets.length, skipped: 0, partial: 0, notDone: 0 },
  });
}
const run = (n: number, daysAgo: number, seconds: number, meters: number | null): Json =>
  record("activities", uuid(n), { id: uuid(n), source: "watch", sport: "running", day: isoDay(daysAgo), startMinute: 420, durationSeconds: seconds, ...(meters === null ? {} : { distanceMeters: meters }), ...(meters === null ? {} : { avgHeartRate: 148 }) });

const PLAN = uuid(50);
const backup = (): Buffer =>
  backupWith([], [
    session(1, 14, [["Squat", 10, 100], ["Squat", 8, 100]]),
    session(2, 7, [["Squat", 10, 100], ["Squat", 9, 100]]),
    session(3, 1, [["Squat", 10, 100], ["Squat", 10, 100], ["Pull-up", 8, null]]),
    run(10, 2, 2700, 9000),
    // On the Sunday before this week, so the week and the two weeks show different totals on any weekday.
    run(11, weekdayIndex() + 1, 3300, 10000),
    run(12, 9, 1800, null),
    record("custom_exercises", uuid(20), { id: uuid(20), name: "Ring row", equipment: "rings", muscles: ["back", "arms"], note: "Piedi avanti, corpo dritto" }),
    record("planned_workouts", PLAN, { id: PLAN, day: isoDay(0), title: "Squat e trazioni", sport: "strength", script: "3x10 Squat 100kg rir 2\n3x8 Pull-up", source: "local", sync: "local-only" }),
  ]);

const problems: string[] = [];
test.beforeEach(() => {
  problems.length = 0;
});

async function look(page: Page, palette: string, name: string): Promise<void> {
  await page.waitForTimeout(300);
  const project = test.info().project.name;
  const where = `${project} ${palette} ${name}`;
  if (!(await noSidewaysScroll(page))) problems.push(`${where}: scrolls sideways`);
  for (const v of await axeViolations(page)) problems.push(`${where}: axe ${v}`);
  for (const s of await smallTargets(page)) problems.push(`${where}: small target ${s}`);
  for (const s of await tallRowTitles(page)) problems.push(`${where}: row title ${s}`);
  for (const s of await layoutProblems(page, { noNesting: true })) problems.push(`${where}: ${s}`);
  for (const s of await rhythmProblems(page)) problems.push(`${where}: rhythm ${s}`);
  for (const s of await unevenRows(page)) problems.push(`${where}: uneven ${s}`);
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${project}-${palette}-${name}.png`, fullPage: true });
}

const SCREENS: readonly (readonly [string, string])[] = [
  ["log", "/training/log?weeks=4"],
  ["exercises", "/training/exercises"],
  ["exercise-new", "/training/exercises?edit=new"],
  ["exercise-custom", "/training/exercises/ring%20row"],
  ["exercise-squat", "/training/exercises/squat"],
  ["prestart", `/workout?planned=${PLAN}`],
  ["plan-editor", `/training/${PLAN}`],
  ["story", "/training/log/session/" + uuid(3) + "/share"],
];

for (const palette of ["forest", "minimal", "vivid"]) {
  test(`V1.2 screens, ${palette}`, async ({ page }) => {
    test.skip(palette !== "forest" && DIR === undefined, "other palettes only when looking at pictures");
    test.setTimeout(300_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await importBackup(page, backup());
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await page.reload();
    for (const [name, path] of SCREENS) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      if (name === "story") await expect(page.locator("canvas[data-drawn]")).toBeVisible();
      if (name === "prestart") await expect(page.getByRole("heading", { name: "La prossima volta" })).toBeVisible();
      await look(page, palette, name);
    }
    expect(problems).toEqual([]);
  });
}

test("the Train tab of the Log stays marked on the exercise pages and the titles match the tabs", async ({ page }) => {
  // The desktop shows the same pages in the sidebar (same `currentPage`, proved in app.test.tsx); the tabs are the phone and tablet way.
  test.skip(test.info().project.name === "desktop", "tabs are on phone and tablet");
  await importBackup(page, backup());
  for (const path of ["/training/exercises", "/training/exercises/squat"]) {
    await page.goto(path);
    const tabs = page.getByRole("navigation", { name: "Pagine della sezione" });
    await expect(tabs.locator('a[aria-current="page"]')).toHaveText("Registro");
  }
  for (const [path, title] of [["/training", "Settimana"], ["/workout", "Sessione"], ["/training/log", "Registro"], ["/training/records", "Massimali"]] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  }
});

test("a custom exercise is added, found after a reload, and the endurance block tells time, distance and pace", async ({ page }) => {
  await importBackup(page, backup());
  await page.goto("/training/exercises?edit=new");
  await page.getByLabel("Nome").fill("Dips alle parallele");
  await page.getByRole("button", { name: "Petto" }).click();
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("link", { name: "Dips alle parallele", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("link", { name: "Dips alle parallele", exact: true })).toBeVisible();
  await page.goto("/training/log?weeks=2");
  const block = page.getByRole("region", { name: "Resistenza" });
  // 2700 + 3300 + 1800 s = 7800 s = 2 h 10; 19 km from 2 of 3 sessions; pace 6000 s / 19 km = 315.8 s/km = 5:16 /km.
  await expect(block.getByText("19 km").first()).toBeVisible();
  await expect(block.getByText("5:16 /km")).toBeVisible();
  await expect(block.getByText(/2 sedute su 3/)).toBeVisible();
});

test("the story picture is made on the device: it downloads as a PNG when the browser cannot share files", async ({ page }) => {
  await importBackup(page, backup());
  await page.goto("/training/log/session/" + uuid(3) + "/share");
  await expect(page.locator("canvas[data-drawn]")).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Scarica immagine" }).click()]);
  expect(download.suggestedFilename()).toBe("sinew-story.png");
  expect(await noSidewaysScroll(page)).toBe(true);
});
