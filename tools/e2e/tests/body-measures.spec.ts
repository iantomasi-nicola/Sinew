import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Body measurements (SNW-2518). Worked out by hand: waist 84 then 82,5 gives a change of −1,5 cm; chest 101 stays with
  one reading, so it has no change yet; the other eight sites were never recorded (not zero).
*/

test("record tape measures, see the change, keep reload, no defects at 390/820/1440", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/progress");
  await page.getByRole("link", { name: "Apri le circonferenze" }).click();
  await expect(page).toHaveURL(/\/progress\/measures$/);
  await page.getByLabel("Vita (cm)").fill("84");
  await page.getByLabel("Petto (cm)").fill("101");
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Misure salvate" })).toBeVisible();
  await page.reload();
  const list = page.getByRole("list", { name: "Andamento" });
  await expect(list.getByText("84 cm")).toBeVisible();
  await expect(list.getByText("Una sola misura: ne serve una seconda").first()).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(2);

  // The same day again replaces the waist (a correction), it does not add a second reading.
  await page.getByLabel("Vita (cm)").fill("82,5");
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(list.getByText("82,5 cm")).toBeVisible();
  await expect(list.getByText("84 cm")).toHaveCount(0);

  for (const [width, height] of [[390, 844], [820, 1180], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/progress/measures");
    await expect(page.getByLabel("Vita (cm)")).toBeVisible();
    expect(await noSidewaysScroll(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    expect(await smallTargets(page)).toEqual([]);
    await shot(page, `measures-${width}`);
  }
  expect(errors).toEqual([]);
});

test("the empty trend is a section with a titled empty state, spaced like its sister screens (SNW-6901)", async ({ page }) => {
  await page.goto("/progress/measures");
  const section = page.getByRole("region", { name: "Andamento" });
  await expect(section.getByRole("heading", { name: "Nessuna misura" })).toBeVisible();
  const [title, lead] = await Promise.all([section.getByRole("heading", { name: "Andamento" }).boundingBox(), section.getByText("Ultima misura e differenza dalla precedente.").boundingBox()]);
  expect((lead?.y ?? 0) - ((title?.y ?? 0) + (title?.height ?? 0))).toBeGreaterThanOrEqual(2);
  expect(await noSidewaysScroll(page)).toBe(true);
});
