import { expect, test, type Page } from "@playwright/test";

/** Console and page errors, collected for the whole test and compared with `[]` at the end. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

/** Restores a backup file through Settings › Restore, like a person would. */
export async function importBackup(page: Page, file: Buffer): Promise<void> {
  await page.goto("/settings/restore");
  await page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: file });
  await expect(page.getByText("Record nel file")).toBeVisible();
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fatto" })).toBeVisible();
}

/** Saves a screenshot to the folder named by E2E_SHOTS, when it is set (for looking at the screens by eye). */
export async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env["E2E_SHOTS"];
  if (dir === undefined) return;
  await page.screenshot({ path: `${dir}/${test.info().project.name}-${name}.png`, fullPage: true });
}

/** Interactive elements smaller than the touch target (44 px), described. */
export async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("a[href], button, input, select, summary, textarea"))) {
      // A link in the title of a list row stretches over the whole row (an ::after), so the row is the target.
      const stretched = el.tagName === "A" && getComputedStyle(el, "::after").position === "absolute" ? el.closest("li") : null;
      const r = (stretched ?? el).getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.bottom <= 0) continue;
      const name = `${el.tagName.toLowerCase()} «${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}»`;
      if (r.height < 43.5) out.push(`${name} is ${String(Math.round(r.height))} px tall`);
      if (el.tagName !== "A" && el.tagName !== "INPUT" && r.width < 43.5) out.push(`${name} is ${String(Math.round(r.width))} px wide`);
    }
    return out;
  });
}

export async function noSidewaysScroll(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
}
