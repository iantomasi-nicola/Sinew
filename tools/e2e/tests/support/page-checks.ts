import { expect, test, type Locator, type Page } from "@playwright/test";

/** The data table of a chart sits in a closed «Dati in tabella» section: open it (once) before reading the table. */
export async function openChartTable(section: Locator): Promise<void> {
  const title = section.getByText("Dati in tabella");
  const details = title.locator("xpath=ancestor::details[1]");
  if (!(await details.evaluate((el) => el.hasAttribute("open")))) await title.click();
}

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

/**
 * Interactive elements smaller than the touch target (44 px), described. With `allowInlineLinks`, a link that is part of a sentence
 * (inline, with text around it) is left out, as WCAG 2.5.8 allows.
 */
export async function smallTargets(page: Page, options: { readonly allowInlineLinks?: boolean } = {}): Promise<string[]> {
  return page.evaluate((allowInline) => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("a[href], button, input, select, summary, textarea"))) {
      // A link or button in the title of a list row stretches over the whole row (an ::after), so the row is the target.
      const stretched = (el.tagName === "A" || el.tagName === "BUTTON") && getComputedStyle(el, "::after").position === "absolute" ? el.closest("li") : null;
      if (allowInline && el.tagName === "A" && getComputedStyle(el).display === "inline" && (el.parentElement?.textContent ?? "").trim() !== (el.textContent ?? "").trim()) continue;
      const r = (stretched ?? el).getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.bottom <= 0) continue;
      const name = `${el.tagName.toLowerCase()} «${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}»`;
      if (r.height < 43.5) out.push(`${name} is ${String(Math.round(r.height))} px tall`);
      if (el.tagName !== "A" && el.tagName !== "INPUT" && r.width < 43.5) out.push(`${name} is ${String(Math.round(r.width))} px wide`);
    }
    return out;
  }, options.allowInlineLinks === true);
}

/** Titles of list rows broken over more than two lines (a name squeezed between a figure and an action), described. */
export async function tallRowTitles(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('li [class*="_title_"]'))) {
      const r = el.getBoundingClientRect();
      const line = parseFloat(getComputedStyle(el).lineHeight);
      if (r.width === 0 || r.height === 0 || Number.isNaN(line)) continue;
      const lines = Math.round(r.height / line);
      if (lines > 2) out.push(`«${(el.textContent ?? "").trim().slice(0, 40)}» takes ${String(lines)} lines`);
    }
    return out;
  });
}

export async function noSidewaysScroll(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
}

/**
 * A field and the action beside it are level: the same top edge, the same height and the same centre line, and the action
 * is to the right of the input (never level with the label above the input, never under it).
 */
export async function expectLevel(input: Locator, action: Locator, where: string): Promise<void> {
  const field = await input.boundingBox();
  const beside = await action.boundingBox();
  expect(field, `${where}: the field is not drawn`).not.toBeNull();
  expect(beside, `${where}: the action is not drawn`).not.toBeNull();
  if (field === null || beside === null) return;
  expect(Math.abs(field.y - beside.y), `${where}: top edges differ (${String(field.y)} vs ${String(beside.y)})`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(field.height - beside.height), `${where}: heights differ (${String(field.height)} vs ${String(beside.height)})`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(field.y + field.height / 2 - (beside.y + beside.height / 2)), `${where}: centre lines differ`).toBeLessThanOrEqual(0.5);
  expect(beside.x, `${where}: the action is not after the input`).toBeGreaterThanOrEqual(field.x + field.width - 0.5);
}
