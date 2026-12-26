import { expect, test } from "./support/test";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/* The structured editor of a script (SNW-444): strength steps in numbers, the time of the whole script scaled, a step taken out of its block. */
const SCRIPT = "10m Z1\n3x (4m Z4, 2m Z1)\n3x8 Squat 60kg rest 90s";

test("a strength step is edited in numbers, the time is scaled by 10 %, a step leaves its block; each with Annulla", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/training/new");
  const script = page.getByRole("textbox", { name: "Script" });
  await script.fill(SCRIPT);
  await expect(page.getByText(/Script valido/)).toBeVisible();
  const steps = page.getByRole("list", { name: "Passi dello script" });
  const panel = page.getByRole("group", { name: "Passo selezionato" });

  // Strength: 4 sets with 70 kg and 2 minutes of rest.
  await steps.getByRole("button", { name: /Squat/ }).click();
  await panel.getByRole("textbox", { name: "Serie" }).fill("4");
  await panel.getByRole("textbox", { name: "Carico (kg)" }).fill("70");
  await panel.getByRole("textbox", { name: "Recupero" }).fill("2:00");
  await shot(page, "training-steps-strength");
  await panel.getByRole("button", { name: "Applica", exact: true }).click();
  await expect(script).toHaveValue(/4x8 Squat \+70kg rest 2m/);
  await page.getByRole("button", { name: "Annulla ultima modifica" }).click();
  await expect(script).toHaveValue(SCRIPT);

  // Scale: +10 % rounded to 15 s; the strength line stays as prescribed.
  await page.getByText("Scala la durata", { exact: true }).click();
  await page.getByRole("button", { name: "+10%", exact: true }).click();
  await expect(script).toHaveValue(/^11m Z1\n3x \(\n {2}4m30s Z4\n {2}2m15s Z1\n\)\n3x8 Squat \+60kg rest 1m30s/);
  await shot(page, "training-steps-scale");
  await page.getByRole("button", { name: "Annulla ultima modifica" }).click();
  await expect(script).toHaveValue(SCRIPT);

  // Out of the block: the second step of the repeat goes after it.
  await steps.getByRole("button", { name: /2m Z1/ }).click();
  await panel.getByRole("button", { name: "Fuori dal blocco" }).click();
  await expect(script).toHaveValue(/3x \(\n {2}4m Z4\n\)\n2m Z1\n/);
  // At the top level there is no block to leave: no such button.
  await steps.getByRole("button", { name: /10m Z1/ }).click();
  await expect(panel.getByRole("button", { name: "Fuori dal blocco" })).toHaveCount(0);

  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await smallTargets(page)).toEqual([]);
  expect(errors).toEqual([]);
});
