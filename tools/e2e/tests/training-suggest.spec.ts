import type { Json } from "@sinew/data";
import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { backupWith } from "./support/backup-file";
import { dayAt, nowMs } from "./support/clock";
import {
  importBackup,
  noSidewaysScroll,
  shot,
  smallTargets,
  watchErrors,
} from "./support/page-checks";

/*
  Records beaten by the live sessions (SNW-448): a proposal on the records page, «Aggiungi» stores it, «Scarta» is remembered.
  Synthetic: a record of Squat 50 kg and a session of Squat 60 kg and a Pull-up of 12 reps against 12 (not beaten). No weekday dependence.
*/
const uuid = (n: number): string =>
  `00000000-0000-4000-8000-${(0xb400 + n).toString(16).padStart(12, "0")}`;
let sequence = 0;
const record = (collection: string, id: string, data: Json): Json => {
  sequence += 1;
  return {
    collection,
    id,
    data,
    hlc: `${String(nowMs() - 120_000 + sequence).padStart(15, "0")}:000000:e2e`,
    deleted: false,
  };
};
const set = (
  index: number,
  label: string,
  loadKg: number,
  reps: number,
): Json => ({
  phase: {
    index,
    kind: "set",
    label,
    reps,
    load: { kg: loadKg },
    setNumber: 1,
    setCount: 1,
  },
  outcome: "done",
  result: { reps, loadKg },
  source: "user",
});

function backup(): Buffer {
  sequence = 0;
  const start = nowMs() - 3_600_000;
  return backupWith(
    [],
    [
      record("personal_records", uuid(1), {
        id: uuid(1),
        kind: "max-load",
        subject: "Squat",
        value: 50,
        unit: "kg",
        day: dayAt(-30),
      }),
      record("personal_records", uuid(2), {
        id: uuid(2),
        kind: "max-load",
        subject: "Panca",
        value: 80,
        unit: "kg",
        day: dayAt(-30),
      }),
      record("workout_sessions", uuid(3), {
        id: uuid(3),
        title: "Forza di prova",
        startedAtMs: start,
        finishedAtMs: start + 1_800_000,
        activeSeconds: 1800,
        totalSeconds: 1800,
        pausedSeconds: 0,
        restSeconds: 0,
        pauses: [],
        closeReason: "completed",
        sets: [set(0, "Squat", 60, 5), set(1, "Panca", 80, 5)],
        counts: { done: 2, skipped: 0, partial: 0, notDone: 0 },
      }),
    ],
  );
}

test("records beaten by a session are proposed and added", async ({
  page,
}) => {
  {
    const errors = watchErrors(page);
    await importBackup(page, backup());
    await page.goto("/training/records");
    const proposals = page.getByRole("list", { name: "Battuti nelle sedute" });
    await expect(proposals.getByText("Squat")).toBeVisible();
    await expect(proposals).toContainText("60 kg");
    // Equal to the record: not a proposal.
    await expect(proposals.getByText("Panca")).toHaveCount(0);
    await shot(page, `training-suggest`);
    expect(await noSidewaysScroll(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    expect(await smallTargets(page)).toEqual([]);

    await proposals.getByRole("button", { name: "Aggiungi" }).click();
    await expect(
      page.getByRole("list", { name: "Massimali e record" }),
    ).toContainText("60 kg");
    await page.reload();
    await expect(
      page.getByRole("list", { name: "Battuti nelle sedute" }),
    ).toHaveCount(0);
    expect(errors).toEqual([]);
  }
});

test("«Scarta» is remembered after a reload", async ({ page }) => {
  await importBackup(page, backup());
  await page.goto("/training/records");
  const proposals = page.getByRole("list", { name: "Battuti nelle sedute" });
  await proposals.getByRole("button", { name: "Scarta" }).click();
  await expect(proposals).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Massimali e record" }),
  ).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Battuti nelle sedute" }),
  ).toHaveCount(0);
});
