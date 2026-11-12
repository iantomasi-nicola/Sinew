import type { Locator } from "@playwright/test";

/** Chooses a past day in the shared day strip: pages back a week at a time until the day is shown, then taps it. */
export async function pickDay(within: Locator, day: string): Promise<void> {
  const radio = within.locator(`input[type="radio"][value="${day}"]`);
  for (let weeks = 0; weeks < 80 && (await radio.count()) === 0; weeks += 1) await within.getByRole("button", { name: "Settimana precedente" }).click();
  await radio.check({ force: true });
}
