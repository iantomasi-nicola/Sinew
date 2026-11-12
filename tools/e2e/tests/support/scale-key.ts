import type { Page } from "@playwright/test";

/** The key section of the scale folds once the key is saved: opens it (a no-op when it is already open) so its parts can be read. */
export async function openKey(page: Page): Promise<void> {
  const section = page.locator("details", { has: page.locator("summary", { hasText: "Chiave della bilancia" }) });
  if ((await section.getAttribute("open")) === null) await section.locator("summary").first().click();
}
