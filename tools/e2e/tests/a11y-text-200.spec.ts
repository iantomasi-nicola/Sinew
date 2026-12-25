import { expect, test, type Page } from "./support/test";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll } from "./support/page-checks";
import { urls } from "./support/routes";

/*
  WCAG 1.4.4 (text resize) and 1.4.10 (reflow): EVERY route (the same list as consistency.spec.ts, samples included) with the root
  font size at 200% on a 390 px phone, and again at 320 px, must have
    - no sideways scroll of the document (a strip that scrolls on purpose, like the tabs, keeps its own overflow);
    - no text hidden by overflow (a box that clips its words, not an ellipsis chosen by design);
    - no two interactive controls drawn on top of each other.

    E2E_PORT=5361 pnpm --filter @sinew/e2e test a11y-text-200 --trace off --project phone --workers 1
*/

async function ready(page: Page): Promise<void> {
  await expect(page.locator("#main:not([aria-busy])")).toBeVisible();
  await page.waitForTimeout(150);
}

/** The elements that stick out of the right edge of the page (the culprits of a sideways scroll). */
async function wideElements(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return Array.from(document.querySelectorAll<HTMLElement>("body *"))
      .filter((el) => {
        // A fixed bar is the viewport's own layer; a strip that scrolls on purpose keeps its own overflow.
        for (let up: HTMLElement | null = el; up !== null; up = up.parentElement) if (up !== el && /auto|scroll|hidden|clip/.test(getComputedStyle(up).overflowX)) return false;
        for (let up: HTMLElement | null = el; up !== null; up = up.parentElement) if (/fixed/.test(getComputedStyle(up).position)) return false;
        return el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }) && el.getBoundingClientRect().right > width + 1;
      })
      .slice(0, 4)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0] ?? ""} right=${String(Math.round(el.getBoundingClientRect().right))}/${String(width)}`);
  });
}

/** Elements that clip their own text: overflow hidden/clip, no ellipsis, and the content is bigger than the box. */
async function clippedText(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("body *"))
      .filter((el) => {
        const cs = getComputedStyle(el);
        if (!/hidden|clip/.test(cs.overflowX + cs.overflowY) || cs.textOverflow === "ellipsis" || cs.display === "none") return false;
        if ((el.textContent ?? "").trim() === "" || el.getBoundingClientRect().width === 0) return false;
        // Text made visually hidden on purpose (clip-path, 1 px box) is for screen readers only.
        if (cs.clipPath !== "none" || !el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true })) return false;
        // A swipeable row hides its swipe actions behind the row on purpose (they are also offered as buttons).
        if (el.className.toString().includes("swipeable")) return false;
        // -webkit-line-clamp is an explicit choice (it shows the ellipsis itself).
        if (cs.webkitLineClamp !== "none" && cs.webkitLineClamp !== "") return false;
        return el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2;
      })
      .slice(0, 4)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0] ?? ""} «${(el.textContent ?? "").trim().slice(0, 30)}»`),
  );
}

/** Pairs of visible controls whose boxes intersect by more than a few px (neither contains the other: a stretched link is meant to). */
async function overlappingControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const items = Array.from(document.querySelectorAll<HTMLElement>("a[href], button, input:not([type=hidden]), select, textarea, summary"))
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      // checkVisibility is false inside a closed <details> (its boxes still exist, but nobody sees or reaches them).
      .filter(({ el, r }) => r.width > 0 && r.height > 0 && el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }) && !el.closest("[inert], [aria-hidden=true]"))
      // A checkbox or radio is drawn by its label (the input itself is the hidden/stretched part of the control).
      .filter(({ el }) => !(el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")));
    // The bars fixed to the viewport float over the page by design: controls are compared inside their own layer.
    const layer = (el: HTMLElement): Element | null => {
      for (let up: HTMLElement | null = el; up !== null; up = up.parentElement) if (/fixed|sticky/.test(getComputedStyle(up).position)) return up;
      return null;
    };
    const name = (el: HTMLElement): string => `${el.tagName.toLowerCase()} «${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 24)}»`;
    const out: string[] = [];
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        if (a === undefined || b === undefined || a.el.contains(b.el) || b.el.contains(a.el)) continue;
        // A label wrapping its own input shares the box on purpose.
        if (layer(a.el) !== layer(b.el)) continue;
        if (a.el.closest("label") !== null && a.el.closest("label") === b.el.closest("label")) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > 4 && h > 4) out.push(`${name(a.el)} over ${name(b.el)}`);
      }
    }
    return out.slice(0, 4);
  });
}

/*
  390 px at 200% text (WCAG 1.4.4), and 320 px at 100% text (WCAG 1.4.10 reflow: 1280 px wide at 400% zoom). 320 px with 200% text
  at once is stricter than both criteria and still scrolls on about fifteen screens: backlog SNW-3800.
*/
for (const [width, zoom] of [[390, "200%"], [320, ""]] as const) {
  test(`every route at ${width === 390 ? "200% text, 390" : "reflow, 320"} px: no sideways scroll, no clipped text, no overlapping controls`, async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "the width is set here; one project is enough");
    test.setTimeout(900_000);
    await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
    await page.setViewportSize({ width, height: 844 });
    const problems: string[] = [];
    for (const url of urls()) {
      await page.goto(url);
      await ready(page);
      await page.evaluate((size) => (document.documentElement.style.fontSize = size), zoom);
      await page.waitForTimeout(100);
      if (!(await noSidewaysScroll(page))) problems.push(`${url}: scrolls sideways: ${(await wideElements(page)).join(" | ")}`);
      for (const c of await clippedText(page)) problems.push(`${url}: clipped text ${c}`);
      for (const o of await overlappingControls(page)) problems.push(`${url}: overlap ${o}`);
      await page.evaluate(() => (document.documentElement.style.fontSize = ""));
    }
    expect(problems).toEqual([]);
  });
}
