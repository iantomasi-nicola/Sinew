import { expect, test, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { advertise, fakeBluetooth, FRAME_250, FRAME_WEIGHT, KEY, MAC } from "./support/fake-bluetooth";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Body composition from the S400 in the real browser (SNW-902, SCI-BC-04). The radio is the fake of `fake-bluetooth`: SYNTHETIC
  packets for an invented key (70.3 kg, 512.3 ohm at 50 kHz, 401.1 ohm at 250 kHz, 75 bpm). The clock is fixed at 07:30 so the
  weighing starts «in protocol»; the profile is invented (man, 30 years, 178 cm). Nothing here is a real person's data.
  Expected (two equations on 70.3 kg / 512.3 ohm): lean mass 55.83..60.33 kg, fat 14.18..20.58 %, margin ±5.15 kg = ±7.3 points.
*/

const MORNING = new Date(2026, 10, 10, 7, 30, 0);

async function expectClean(page: Page): Promise<void> {
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
}

const card = (page: Page) => page.locator("section", { has: page.getByRole("heading", { name: "Composizione corporea" }) });

test("raw weighing saved in protocol, estimate off by default, then the range with its margin, an external reference, reload and offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  await page.clock.setFixedTime(MORNING);
  await fakeBluetooth(page, "works");

  await page.goto("/energy/profile");
  await page.getByRole("radio", { name: "Maschio", exact: true }).click();
  await page.getByLabel("Data di nascita").fill("1996-11-10");
  await page.getByLabel("Altezza (cm)").fill("178");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page).toHaveURL("/energy");

  await page.goto("/settings/scale");
  await page.getByLabel(/Chiave \(32/).fill(KEY);
  await page.getByLabel(/Indirizzo MAC/).fill(MAC);
  await page.getByRole("button", { name: "Salva la chiave" }).click();
  await page.getByRole("button", { name: "Cerca la bilancia" }).click();
  await advertise(page, FRAME_WEIGHT);
  await advertise(page, FRAME_250);
  await expect(page.getByText(/Peso e impedenza a due frequenze ricevuti/)).toBeVisible();
  await expect(page.getByRole("switch", { name: "In protocollo" })).toHaveAttribute("aria-checked", "true");
  await shot(page, "bia-reading");
  await expectClean(page);
  await page.getByRole("button", { name: "Salva il peso" }).click();
  await expect(page.getByText("Peso salvato nel check-in.")).toBeVisible();

  // Off by default: nothing computed, the reason in one sentence.
  const section = card(page);
  const toggle = section.getByRole("switch", { name: "Stima dall'impedenza" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(section.getByText(/Nessuna equazione è validata/)).toBeVisible();
  await expect(section.getByText("Massa magra")).toHaveCount(0);
  await shot(page, "bia-off");

  await toggle.click();
  await expect(section.getByText("Stimato · confidenza bassa")).toBeVisible();
  await expect(section.locator("dl", { hasText: "Massa magra" })).toContainText("55,8–60,3");
  await expect(section.locator("dl", { hasText: "Massa magra" })).toContainText("± 5,2 kg");
  await expect(section.locator("dl", { hasText: /^Grasso/ })).toContainText("14,2–20,6");
  await expect(section.getByText(/Una pesata in protocollo/)).toBeVisible();
  await shot(page, "bia-estimate");
  await expectClean(page);

  await section.locator("summary", { hasText: "Come è calcolato" }).click();
  await expect(section.getByText(/Il limite alto della massa magra viene da Matias 2021/)).toBeVisible();
  await section.locator("summary", { hasText: "Riferimento esterno" }).click();
  await section.getByLabel("Giorno della misura").fill("2026-11-10");
  await section.getByLabel("Grasso misurato (%)").fill("15");
  await section.getByRole("button", { name: "Salva il riferimento" }).click();
  await expect(page.getByText("Riferimento salvato.")).toBeVisible();
  // One snackbar at most on the page (the weighing one): the reference is confirmed in place, never as a second, overlapping bar.
  await expect(page.locator("[class*=\"_snackbar_\"]")).toHaveCount(1);
  const calibrated = section.locator("dl", { hasText: "Grasso corretto" });
  await expect(calibrated).toContainText("15,0");
  // The tiles of one row keep their values on one line even when their notes differ in length.
  const tops = await section.locator("[role=group] dl dd").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  const rowTops = await section.locator("[role=group] dl").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  for (const [i, top] of rowTops.entries()) for (const [j, other] of rowTops.entries()) if (top === other) expect(Math.abs((tops[i] ?? 0) - (tops[j] ?? 0))).toBeLessThanOrEqual(1);
  await shot(page, "bia-reference");
  await expectClean(page);

  // After a reload, and offline, the switch, the reference and the estimate are still there (all from local records).
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(card(page).locator("dl", { hasText: "Grasso corretto" })).toContainText("15,0");
  await context.setOffline(true);
  await page.reload();
  await expect(card(page).locator("dl", { hasText: "Massa magra" })).toContainText("55,8–60,3");
  await context.setOffline(false);
  expect(errors).toEqual([]);
});
