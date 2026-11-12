import type { Locator } from "@playwright/test";

/** Chooses a day in the shared day strip: pages a week at a time (back or forward) until the day is shown, then taps it. */
export async function pickDay(within: Locator, day: string): Promise<void> {
  const radio = within.locator(`input[type="radio"][value="${day}"]`);
  for (let weeks = 0; weeks < 80 && (await radio.count()) === 0; weeks += 1) {
    const shown = (await within.locator('input[type="radio"]').first().getAttribute("value")) ?? day;
    await within.getByRole("button", { name: day < shown ? "Settimana precedente" : "Settimana successiva" }).click();
  }
  await radio.check({ force: true });
}
