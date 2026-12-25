import { expect, test, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll } from "./support/page-checks";

/*
  Accessibility audit of every screen on SYNTHETIC data, beyond axe: one h1, landmarks, document language, a visible focus ring
  on every control reached with Tab, text at 200% without sideways scroll or clipping, more-contrast and reduced-motion media.
  What it cannot prove (a real screen reader, TalkBack/VoiceOver) is listed in docs/ACCESSIBILITY.md.

    E2E_PORT=5112 pnpm --filter @sinew/e2e test a11y-audit --trace off
*/
const ROUTES = ["/", "/more", "/settings", "/account", "/pantry", "/shopping", "/shopping/store", "/meals", "/meals/spending", "/meals/prices", "/meals/micros", "/meals/fueling", "/meals/supplements", "/meals/reminders", "/meals/optimize", "/checkin", "/checkin/supplements", "/progress", "/progress/photos", "/energy", "/report", "/energy/profile", "/foods", "/foods/recipes", "/training", "/training/race", "/calendar", "/intervals", "/settings/scale", "/settings/history", "/workout", "/style", "/no-such-page"];

/** Screens that still scroll sideways at 200% text, with the evidence in the backlog (SNW-2802): the measure stays on for everything else. */
const KNOWN_WIDE_AT_200 = new Set(["phone /checkin", "phone /foods", "phone /calendar", "desktop /", "desktop /checkin", "desktop /workout"]);

async function ready(page: Page): Promise<void> {
  await expect(page.locator("#main:not([aria-busy])")).toBeVisible();
  await page.waitForTimeout(250);
}

/** The elements that stick out of the right edge of the page, described (the culprits of a sideways scroll). */
async function wideElements(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return Array.from(document.querySelectorAll<HTMLElement>("body *"))
      .filter((el) => {
        // A strip that scrolls on purpose (the tabs) keeps its own overflow.
        for (let up: HTMLElement | null = el.parentElement; up !== null; up = up.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(up).overflowX)) return false;
        return el.getBoundingClientRect().right > width + 1 && getComputedStyle(el).position !== "fixed";
      })
      .slice(0, 4)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0] ?? ""} right=${String(Math.round(el.getBoundingClientRect().right))}/${String(width)}`);
  });
}

/** Tab through the page: every control reached must show a focus indicator (outline or ring). */
async function focusProblems(page: Page, limit: number): Promise<string[]> {
  const problems: string[] = [];
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press("Tab");
    const state = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (el === null || el === document.body) return null;
      const cs = getComputedStyle(el);
      const after = getComputedStyle(el, "::after");
      const visible = (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow !== "none" && cs.boxShadow !== "") || (after.outlineStyle !== "none" && parseFloat(after.outlineWidth) > 0);
      // A control may show the ring on its wrapper (a row link stretched over the row, a hidden checkbox behind a label).
      const parentRing = el.parentElement !== null && getComputedStyle(el.parentElement).outlineStyle !== "none";
      const r = el.getBoundingClientRect();
      return { name: `${el.tagName.toLowerCase()} «${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}»`, visible: visible || parentRing, drawn: r.width > 0 && r.height > 0, href: el.getAttribute("href") };
    });
    if (state === null) break;
    if (state.drawn && !state.visible) problems.push(`no focus ring on ${state.name}`);
  }
  return problems;
}

test("every screen: one h1, landmarks, language, focus rings, text at 200%", async ({ page }) => {
  test.setTimeout(600_000);
  await importBackup(page, kitchenBackup());
  const problems: string[] = [];
  for (const route of ROUTES) {
    await page.goto(route);
    await ready(page);
    const label = `${test.info().project.name} ${route}`;
    const structure = await page.evaluate(() => ({
      h1: document.querySelectorAll("h1").length,
      main: document.querySelectorAll("main, [role=main]").length,
      lang: document.documentElement.lang,
      title: document.title.trim(),
      skip: document.querySelector("a[href='#main']") !== null,
    }));
    if (structure.h1 !== 1) problems.push(`${label}: ${String(structure.h1)} h1`);
    if (structure.main !== 1) problems.push(`${label}: ${String(structure.main)} main landmarks`);
    if (structure.lang !== "it") problems.push(`${label}: lang is «${structure.lang}»`);
    if (structure.title === "") problems.push(`${label}: empty document title`);
    if (!structure.skip) problems.push(`${label}: no skip link`);
    for (const v of await axeViolations(page)) problems.push(`${label}: axe ${v}`);
    for (const p of await focusProblems(page, 40)) problems.push(`${label}: ${p}`);

    // Text at 200%: everything is in rem, so the root size is the zoom.
    await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    await page.waitForTimeout(100);
    if (!KNOWN_WIDE_AT_200.has(label) && !(await noSidewaysScroll(page))) problems.push(`${label}: scrolls sideways at 200% text: ${(await wideElements(page)).join(" | ")}`);
    const clipped = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>("button, a[href], h1, h2, label, summary")).filter((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && cs.overflow === "hidden" && cs.textOverflow !== "ellipsis" && el.scrollHeight > el.clientHeight + 2 && el.scrollWidth <= el.clientWidth + 2;
      }).map((el) => `«${(el.textContent ?? "").trim().slice(0, 30)}»`),
    );
    for (const c of clipped) problems.push(`${label}: text clipped at 200% ${c}`);
    await page.evaluate(() => (document.documentElement.style.fontSize = ""));
  }
  expect(problems).toEqual([]);
});

test("the document language follows the interface language", async ({ page }) => {
  await page.goto("/settings");
  await ready(page);
  expect(await page.evaluate(() => document.documentElement.lang)).toBe("it");
  await page.getByRole("radio", { name: "English" }).check().catch(async () => page.getByText("English", { exact: true }).click());
  await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe("en");
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => document.documentElement.lang)).toBe("en");
});

test("more contrast strengthens borders; reduced motion stops the animations", async ({ page }) => {
  await page.goto("/settings");
  await ready(page);
  const hairline = (): Promise<string> => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--color-hairline").trim());
  const normal = await hairline();
  await page.emulateMedia({ contrast: "more" });
  const more = await hairline();
  expect(more).not.toBe(normal);
  await page.emulateMedia({ contrast: "no-preference", reducedMotion: "reduce" });
  const duration = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--motion-base").trim());
  expect(["0ms", "0s"]).toContain(duration);
  const running = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getTiming().iterations === Infinity && a.playState === "running").length);
  expect(running).toBe(0);
});
