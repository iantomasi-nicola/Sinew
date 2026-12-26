import type { Json } from "@sinew/data";
import { expect, test } from "./support/test";
import { backupWith } from "./support/backup-file";
import { dayAt, nowMs } from "./support/clock";
import { importBackup, noSidewaysScroll, shot, smallTargets } from "./support/page-checks";

/* Lock and unlock a planned workout from its sheet (SNW-447), with undo. Synthetic workout planned for TODAY: no weekday dependence. */
const ID = "00000000-0000-4000-8000-00000000b501";

const backup = (): Buffer =>
  backupWith([], [
    { collection: "planned_workouts", id: ID, data: { id: ID, day: dayAt(0), title: "Blocco di prova", sport: "running", script: "30m Z2\n", source: "local", sync: "local-only" } as Json, hlc: `${String(nowMs() - 120_000).padStart(15, "0")}:000000:e2e`, deleted: false },
  ]);

test("the lock is reachable the moment the sheet opens: «Blocca» is not under the action bar, at any width", async ({ page }) => {
  await importBackup(page, backup());
  await page.goto("/training");
  await page.getByRole("link", { name: "Blocco di prova: azioni" }).click();
  const dialog = page.getByRole("dialog", { name: "Blocco di prova" });
  const lock = dialog.getByRole("button", { name: "Blocca", exact: true });
  await expect(lock).toBeVisible();
  // Let the sheet finish sliding in, then measure without scrolling: the whole button sits above the actions' bar and inside the viewport.
  await page.waitForTimeout(600);
  const bar = dialog.locator("footer");
  const [lockBox, barBox] = [await lock.boundingBox(), await bar.boundingBox()];
  const height = page.viewportSize()?.height ?? 0;
  expect(lockBox).not.toBeNull();
  expect(barBox).not.toBeNull();
  expect((lockBox?.y ?? 0) + (lockBox?.height ?? 0)).toBeLessThanOrEqual(Math.min(barBox?.y ?? 0, height));
});

test("a workout is locked, then refuses to move, then is unlocked; undo restores each step", async ({ page }) => {
  await importBackup(page, backup());
  await page.goto("/training");
  await page.getByRole("link", { name: "Blocco di prova: azioni" }).click();
  const dialog = page.getByRole("dialog", { name: "Blocco di prova" });
  await shot(page, "training-lock-sheet");
  await dialog.getByRole("button", { name: "Blocca", exact: true }).click();
  await expect(page.getByText("Blocco di prova bloccato.")).toBeVisible();
  await shot(page, "training-locked");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await smallTargets(page)).toEqual([]);

  // Undo from the snackbar unlocks; lock again, then reload: the sheet shows the lock and moving is refused.
  await page.getByRole("button", { name: "Annulla", exact: true }).first().click();
  await page.getByRole("link", { name: "Blocco di prova: azioni" }).click();
  await expect(page.getByRole("dialog", { name: "Blocco di prova" }).getByRole("button", { name: "Blocca", exact: true })).toBeVisible();
  await page.getByRole("dialog", { name: "Blocco di prova" }).getByRole("button", { name: "Blocca", exact: true }).click();
  await expect(page.getByText("Blocco di prova bloccato.")).toBeVisible();
  await page.reload();
  await page.getByRole("link", { name: "Blocco di prova: azioni" }).click();
  const again = page.getByRole("dialog", { name: "Blocco di prova" });
  await expect(again.getByText(/È bloccato/)).toBeVisible();
  await expect(again.getByRole("button", { name: "Sposta", exact: true })).toBeDisabled();
  await again.getByRole("button", { name: "Sblocca", exact: true }).click();
  await expect(page.getByText("Blocco di prova sbloccato.")).toBeVisible();
  await page.getByRole("link", { name: "Blocco di prova: azioni" }).click();
  await expect(page.getByRole("dialog", { name: "Blocco di prova" }).getByText(/È bloccato/)).toHaveCount(0);
});
