import type { Json } from "@sinew/data";
import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { backupWith } from "./support/backup-file";
import { nowMs } from "./support/clock";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Exercises and strength statistics in a real browser. Synthetic history, worked out by hand:
    Squat (100 kg, 2 sets): 14 days ago 10+8 reps, 7 days ago 10+9, 1 day ago 10+10  -> the last session reached the top of 6-10: 100 -> 102 kg, 6 reps
    Pull-up (no load):      1 day ago 8 reps                                          -> «aim at 9 reps»
    volume in the last 4 weeks: Squat (18+19+20) x 100 = 5700 kg
*/

const DAY = 86_400_000;
const uuid = (n: number): string => `00000000-0000-4000-8000-${(n + 700).toString(16).padStart(12, "0")}`;
let sequence = 0;
const record = (id: string, data: Json): Json => {
  sequence += 1;
  return { collection: "workout_sessions", id, data, hlc: `${String(nowMs() - 120_000 + sequence).padStart(15, "0")}:000000:e2e`, deleted: false };
};

function session(n: number, daysAgo: number, sets: readonly (readonly [string, number, number | null])[]): Json {
  const start = nowMs() - daysAgo * DAY;
  return record(uuid(n), {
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
    sets: sets.map(([label, reps, load], i) => ({
      phase: { index: i, kind: "set", label, reps: 10, setNumber: i + 1, setCount: sets.length },
      outcome: "done",
      result: { reps, ...(load === null ? {} : { loadKg: load }) },
      source: "user",
    })),
    counts: { done: sets.length, skipped: 0, partial: 0, notDone: 0 },
  });
}

const backup = (): Buffer =>
  backupWith([], [
    session(1, 14, [["Squat", 10, 100], ["Squat", 8, 100]]),
    session(2, 7, [["Squat", 10, 100], ["Squat", 9, 100]]),
    session(3, 1, [["Squat", 10, 100], ["Squat", 10, 100], ["Pull-up", 8, null]]),
  ]);

test("strength totals by period, the exercise library, and an exercise with its bests and what to do next", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, backup());

  await page.goto("/training/log");
  const period = page.getByRole("radiogroup", { name: "Periodo in settimane" });
  await expect(period).toBeVisible();
  await period.getByRole("radio", { name: "4 sett.", exact: true }).click({ force: true });
  await expect(page.getByText("5700").first()).toBeVisible();
  await period.getByRole("radio", { name: "1 sett.", exact: true }).click({ force: true });
  await expect(page.getByText("2000").first()).toBeVisible(); // only the session of yesterday: 20 reps x 100 kg
  await shot(page, "training-strength-stats");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await smallTargets(page)).toEqual([]);

  await page.getByRole("link", { name: "Esercizi", exact: true }).first().click();
  await expect(page).toHaveURL(/\/training\/exercises$/);
  await expect(page.getByRole("link", { name: "Squat" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Pull-up" })).toBeVisible();
  await shot(page, "training-exercises-library");
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  await page.getByRole("link", { name: "Squat" }).click();
  await expect(page).toHaveURL(/\/training\/exercises\/squat/);
  await expect(page.getByText("Sali da 100 a 102 kg")).toBeVisible();
  await shot(page, "training-exercise-detail");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // The rule is in the URL: a smaller range changes the answer.
  await page.getByRole("textbox", { name: "Rip. massime" }).fill("12");
  await expect(page).toHaveURL(/max=12/);
  await expect(page.getByText(/Stesso carico, punta a 11 ripetizioni/)).toBeVisible();

  await page.goto("/training/exercises/pull%20up");
  await expect(page.getByText(/Stesso carico, punta a 9 ripetizioni/)).toBeVisible();
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});
