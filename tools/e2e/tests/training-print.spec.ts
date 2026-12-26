import { expect, test } from "./support/test";
import { importBackup, noSidewaysScroll, shot, smallTargets } from "./support/page-checks";
import { ids, trainingBackup } from "./support/training-backup";

/* The session detail printed as a PDF with the browser's own print (SNW-149): no library, nothing sent. Synthetic week, relative days. */
test("a session prints on paper without the app around it", async ({ page }) => {
  await importBackup(page, trainingBackup());
  await page.goto(`/training/log/session/${ids.session}`);
  await expect(page.getByRole("heading", { level: 1, name: "Squat di prova" })).toBeVisible();
  const print = page.getByRole("button", { name: "Stampa / PDF" });
  await expect(print).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "training-print-screen");

  await page.evaluate(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => {
      (window as unknown as { printed: number }).printed += 1;
    };
  });
  await print.click();
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);

  // On paper: the buttons and the app bars are gone, the figures stay, ink is dark on white.
  await page.emulateMedia({ media: "print" });
  await expect(print).toBeHidden();
  await expect(page.getByRole("link", { name: "Condividi" })).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: "Squat di prova" })).toBeVisible();
  const colours = await page.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, ink: getComputedStyle(document.body).color }));
  expect(colours.bg).toBe("rgb(255, 255, 255)");
  expect(colours.ink).toBe("rgb(0, 0, 0)");
  await shot(page, "training-print-paper");
});
