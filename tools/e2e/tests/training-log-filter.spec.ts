import { readFile } from "node:fs/promises";
import { expect, test } from "./support/test";
import { importBackup, noSidewaysScroll, shot, smallTargets } from "./support/page-checks";
import { trainingBackup } from "./support/training-backup";

/* The log filtered by sport and period, and exported as CSV (SNW-449). The synthetic week of support/training-backup.ts, relative days only. */
test("the log is filtered by sport and by period, the filter lives in the address, and the shown rows export as CSV", async ({ page }) => {
  await importBackup(page, trainingBackup());
  await page.goto("/training/log");
  const list = page.getByRole("list", { name: "Registro" });
  // Everything: the guided session, the manual run of this week and the old run (the intervals copy of the manual one is hidden).
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await shot(page, "training-log-filters");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await smallTargets(page)).toEqual([]);

  await page.getByRole("combobox", { name: "Periodo" }).selectOption("7");
  await expect(page).toHaveURL(/period=7/);
  await expect(list.getByRole("listitem")).toHaveCount(2);

  await page.getByRole("combobox", { name: "Sport" }).selectOption("running");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(page).toHaveURL(/sport=running/);

  // The address keeps the filters after a reload.
  await page.reload();
  await expect(list.getByRole("listitem")).toHaveCount(1);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Esporta CSV" }).click();
  const file = await download;
  const text = await readFile((await file.path()) ?? "", "utf8");
  const lines = text.split("\n");
  expect(lines[0]).toBe("day,kind,sport_or_title,source,seconds,meters");
  expect(lines).toHaveLength(2);
  expect(lines[1]).toMatch(/^\d{4}-\d{2}-\d{2},activity,running,manual,3600,10000$/);

  await page.getByRole("combobox", { name: "Sport" }).selectOption("");
  await page.getByRole("combobox", { name: "Periodo" }).selectOption("");
  await page.getByRole("combobox", { name: "Sport" }).selectOption("live");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list).toContainText("Squat di prova");
});

/* A session written by hand can be corrected (SNW-449); one recorded by a device cannot, it is theirs. */
test("a manual session is corrected from its detail, Annulla restores it, and a watch recording has no Modifica", async ({ page }) => {
  await importBackup(page, trainingBackup());
  await page.goto("/training/log?sport=running&period=7");
  const list = page.getByRole("list", { name: "Registro" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list).toContainText("10 km");
  await list.getByRole("link").first().click();
  await expect(page.getByRole("link", { name: "Modifica", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Modifica", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Durata (minuti)" })).toHaveValue("60");
  await page.getByRole("textbox", { name: "Durata (minuti)" }).fill("45");
  await page.getByRole("textbox", { name: "Distanza (km)" }).fill("8");
  await shot(page, "training-log-edit");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText(/aggiornata\.$/)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Corsa");
  await expect(page.getByText("8,0 km")).toBeVisible();
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(page.getByText("10,0 km")).toBeVisible();

  // The guided session is not an activity: nothing to correct there.
  await page.goto("/training/log");
  await page.getByRole("list", { name: "Registro" }).getByRole("link", { name: "Squat di prova" }).click();
  await expect(page.getByRole("link", { name: "Modifica", exact: true })).toHaveCount(0);
});
